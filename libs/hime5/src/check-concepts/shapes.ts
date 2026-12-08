import {
  isCallExpression,
  isInterfaceDeclaration,
  isModuleBlock,
  isModuleDeclaration,
  isObjectLiteralExpression,
  isStringLiteral,
  isTypeAliasDeclaration,
  isTypeLiteralNode,
  isVariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  EnumDeclaration,
  InterfaceDeclaration,
  Node,
  Program,
  SourceFile,
  TypeSymbol,
  Type,
  TypeAliasDeclaration,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import { CANDIDATE_LIMIT, problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { declarationKey, describeLibraryType, isObjectType } from "@r_masseater/repo-kit/project";
import type { DeclarationLocation, LibraryShape } from "@r_masseater/repo-kit/project";
import {
  descendantsOf,
  isGenericDeclaration,
  isTypeDeclaration,
  symbolAtLocation,
} from "@r_masseater/repo-kit/syntax";
import { schemaTypeOf } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, Order, pipe } from "effect";

import { derivedDeclarationsOf } from "./derivation.ts";
import { declaredBy, openTypeIdsOf, sameProperty } from "./property-match.ts";
import type { OpenTypeIds } from "./property-match.ts";

/** @hime5 hime5.shapes.shape-context */
export interface ShapeContext {
  readonly checker: Checker;
  readonly program: Program;
  readonly shapes: readonly LibraryShape[];
}

/** @hime5 hime5.shapes.shape-site */
interface ShapeSite {
  readonly node: Node;
  readonly type: Type;
}

/** @hime5 hime5.shapes.shape-match */
interface ShapeMatch {
  readonly shape: LibraryShape;
  readonly extra: number;
}

/** @hime5 hime5.shapes.minimum-properties */
const MINIMUM_SHAPE_PROPERTIES = 3;

/** @hime5 hime5.shapes.exact-match */
const EXACT = 0;

const augmentsAModule = (node: Node): boolean => {
  const block = node.parent;
  return (
    isModuleBlock(block) && isModuleDeclaration(block.parent) && isStringLiteral(block.parent.name)
  );
};

const isPlainInterface = (node: Node): node is InterfaceDeclaration =>
  isInterfaceDeclaration(node) && !isGenericDeclaration(node) && !augmentsAModule(node);

const isPlainTypeLiteral = (node: Node): node is TypeAliasDeclaration =>
  isTypeAliasDeclaration(node) && !isGenericDeclaration(node) && isTypeLiteralNode(node.type);

const isDeclaredShape = (node: Node): node is InterfaceDeclaration | TypeAliasDeclaration =>
  isPlainInterface(node) || isPlainTypeLiteral(node);

const declaredShapeOf =
  (checker: Checker) =>
  (node: Node): Option.Option<Type> =>
    Option.liftPredicate(node, isDeclaredShape).pipe(
      Option.map((declaration) => checker.getTypeAtLocation(declaration.name)),
    );

const schemaShapeOf =
  (checker: Checker) =>
  (node: Node): Option.Option<Type> => {
    if (!isCallExpression(node)) {
      return Option.none();
    }
    const { arguments: callArguments } = node;
    if (
      !pipe(
        callArguments,
        Arr.some((argument) => isObjectLiteralExpression(argument)),
      )
    ) {
      return Option.none();
    }
    return schemaTypeOf(checker)(checker.getTypeAtLocation(node)).pipe(
      Option.filter((type) => isObjectType(checker)(type)),
    );
  };

const shapeSitesIn =
  (checker: Checker) =>
  (sourceFile: SourceFile): readonly ShapeSite[] =>
    Arr.getSomes(
      pipe(
        descendantsOf(sourceFile),
        Arr.map((node) =>
          declaredShapeOf(checker)(node).pipe(
            Option.orElse(() => schemaShapeOf(checker)(node)),
            Option.map((type) => ({ node, type })),
          ),
        ),
      ),
    );

/** @hime5 hime5.shapes.local-property */
interface LocalProperty {
  readonly name: string;
  readonly type: Type;
}

/** @hime5 hime5.shapes.indexed-declaration */
type IndexedDeclaration =
  | TypeAliasDeclaration
  | InterfaceDeclaration
  | EnumDeclaration
  | VariableDeclaration;

const isIndexedDeclaration = (node: Node): node is IndexedDeclaration =>
  isTypeDeclaration(node) || isVariableDeclaration(node);

const declarationAt =
  (program: Program) =>
  (location: DeclarationLocation): Option.Option<IndexedDeclaration> =>
    Option.fromUndefinedOr(program.getSourceFile(location.file)).pipe(
      Option.flatMap((sourceFile) =>
        Arr.findFirst(
          descendantsOf(sourceFile),
          (node): node is IndexedDeclaration =>
            node.pos === location.pos && node.kind === location.kind && isIndexedDeclaration(node),
        ),
      ),
    );

const shapeTypeOf =
  (context: ShapeContext) =>
  (shape: LibraryShape): Option.Option<Type> => {
    const { checker } = context;
    return declarationAt(context.program)(shape.declaration).pipe(
      Option.flatMap((declaration) =>
        symbolAtLocation(checker)(declaration.name).pipe(
          Option.flatMap((symbol) => {
            if (shape.form === "declared") {
              return Option.some(checker.getDeclaredTypeOfSymbol(symbol));
            }
            return schemaTypeOf(checker)(checker.getTypeOfSymbolAtLocation(symbol, declaration));
          }),
        ),
      ),
    );
  };

const hasEveryName =
  (locals: readonly LocalProperty[]) =>
  (shape: LibraryShape): boolean => {
    const names: ReadonlySet<string> = new Set(shape.propertyNames);
    return pipe(
      locals,
      Arr.every((local) => names.has(local.name)),
    );
  };

const matchOf =
  (context: ShapeContext, open: OpenTypeIds) =>
  (locals: readonly LocalProperty[], shape: LibraryShape): Option.Option<ShapeMatch> => {
    const { checker } = context;
    const matches = shapeTypeOf(context)(shape).pipe(
      Option.exists((shapeType) =>
        pipe(
          locals,
          Arr.every((local) =>
            Option.fromUndefinedOr(checker.getPropertyOfType(shapeType, local.name)).pipe(
              Option.exists(
                (library) =>
                  declaredBy(shape)(library) &&
                  sameProperty({ checker, open })(local.type, library),
              ),
            ),
          ),
        ),
      ),
    );
    if (!matches) {
      return Option.none();
    }
    return Option.some({ shape, extra: shape.propertyNames.length - locals.length });
  };

const localPropertiesOf =
  (checker: Checker) =>
  (symbols: readonly TypeSymbol[]): readonly LocalProperty[] =>
    pipe(
      Arr.zip(symbols, checker.getTypeOfSymbol(symbols)),
      Arr.map(([symbol, type]) => ({ name: symbol.name, type })),
    );

const matchOrder = Order.mapInput(Order.Number, (match: ShapeMatch) => match.extra);

const shapeProblem = (site: ShapeSite, matches: readonly ShapeMatch[]): Problem => {
  const shown = pipe(
    Arr.take(matches, CANDIDATE_LIMIT),
    Arr.map((match) => describeLibraryType(match.shape)),
    Arr.join(", "),
  );
  const advice = Option.match(
    Arr.findFirst(matches, (match) => match.extra === EXACT),
    {
      onNone: () =>
        "Derive it from the library type, for example with Pick, instead of copying its properties.",
      onSome: () => "Use the library type instead of copying it.",
    },
  );
  return problemAt({ rule: "library-shape", message: `This shape copies ${shown}. ${advice}` })(
    site.node,
  );
};

const candidatesOf =
  (context: ShapeContext, open: OpenTypeIds) =>
  (site: ShapeSite, locals: readonly LocalProperty[]): readonly ShapeMatch[] => {
    const derived = derivedDeclarationsOf(context.checker)(site.node);
    const named = pipe(context.shapes, Arr.filter(hasEveryName(locals)));
    if (
      pipe(
        named,
        Arr.some((shape) => derived.has(declarationKey(shape.declaration))),
      )
    ) {
      return [];
    }
    const candidates = pipe(
      named,
      Arr.map((shape) => matchOf(context, open)(locals, shape)),
      Arr.getSomes,
    );
    return Arr.sort(candidates, matchOrder);
  };

const shapeProblemOf =
  (context: ShapeContext, open: OpenTypeIds) =>
  (site: ShapeSite): Option.Option<Problem> => {
    const symbols = context.checker.getPropertiesOfType(site.type);
    if (symbols.length < MINIMUM_SHAPE_PROPERTIES) {
      return Option.none();
    }
    const locals = localPropertiesOf(context.checker)(symbols);
    return Option.liftPredicate(
      candidatesOf(context, open)(site, locals),
      Arr.isReadonlyArrayNonEmpty,
    ).pipe(Option.map((found) => shapeProblem(site, found)));
  };

export const shapeProblemsIn =
  (context: ShapeContext) =>
  (sourceFile: SourceFile): readonly Problem[] => {
    const sites = shapeSitesIn(context.checker)(sourceFile);
    if (!Arr.isReadonlyArrayNonEmpty(sites)) {
      return [];
    }
    const open = openTypeIdsOf(context.checker);
    return Arr.getSomes(
      pipe(
        sites,
        Arr.map((site) => shapeProblemOf(context, open)(site)),
      ),
    );
  };
