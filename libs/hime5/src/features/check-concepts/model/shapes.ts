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

/** Type checker, program and library types the shape check compares local declarations against. */
export interface ShapeContext {
  readonly checker: Checker;
  readonly program: Program;
  readonly shapes: readonly LibraryShape[];
}

/** Local declaration or schema whose properties are compared with library types. */
interface ShapeSite {
  readonly node: Node;
  readonly type: Type;
}

/** Library type a local shape copies, with how many properties the library has beyond it. */
interface ShapeMatch {
  readonly shape: LibraryShape;
  readonly extra: number;
}

/**
 * Fewest properties a local shape must have before it is reported as a copy, so tiny shapes are
 * left alone.
 * @hime5 hime5.shapes.minimum-properties
 */
const MINIMUM_SHAPE_PROPERTIES = 3;

/**
 * Count of extra library properties meaning the local shape copies the library type in full.
 * @hime5 hime5.shapes.exact-match
 */
const EXACT = 0;

/**
 * Tells whether a declaration sits inside a module augmentation, which must repeat library shapes.
 */
const augmentsAModule = (node: Node): boolean => {
  const block = node.parent;
  return (
    isModuleBlock(block) && isModuleDeclaration(block.parent) && isStringLiteral(block.parent.name)
  );
};

/** Recognizes an interface that is neither generic nor a module augmentation. */
const isPlainInterface = (node: Node): node is InterfaceDeclaration =>
  isInterfaceDeclaration(node) && !isGenericDeclaration(node) && !augmentsAModule(node);

/** Recognizes a non-generic type alias written as an object literal type. */
const isPlainTypeLiteral = (node: Node): node is TypeAliasDeclaration =>
  isTypeAliasDeclaration(node) && !isGenericDeclaration(node) && isTypeLiteralNode(node.type);

/** Recognizes a declaration whose properties can be compared with a library type. */
const isDeclaredShape = (node: Node): node is InterfaceDeclaration | TypeAliasDeclaration =>
  isPlainInterface(node) || isPlainTypeLiteral(node);

/** Gives the type of a declared interface or object type alias. */
const declaredShapeOf =
  (checker: Checker) =>
  (node: Node): Option.Option<Type> =>
    Option.liftPredicate(node, isDeclaredShape).pipe(
      Option.map((declaration) => checker.getTypeAtLocation(declaration.name)),
    );

/** Gives the decoded object type of a schema built from an object literal. */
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

/** Finds every declared shape and schema shape in a file. */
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

/** Property of a local shape with its type. */
interface LocalProperty {
  readonly name: string;
  readonly type: Type;
}

/** Declarations a library type index can point to. */
type IndexedDeclaration =
  | TypeAliasDeclaration
  | InterfaceDeclaration
  | EnumDeclaration
  | VariableDeclaration;

/** Recognizes a type declaration or variable declaration. */
const isIndexedDeclaration = (node: Node): node is IndexedDeclaration =>
  isTypeDeclaration(node) || isVariableDeclaration(node);

/** Finds the declaration at a recorded file position. */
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

/** Gives the type of a library shape, its declared type or the type a schema decodes to. */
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

/** Tells whether a library shape has a property of every name the local shape has. */
const hasEveryName =
  (locals: readonly LocalProperty[]) =>
  (shape: LibraryShape): boolean => {
    const names: ReadonlySet<string> = new Set(shape.propertyNames);
    return pipe(
      locals,
      Arr.every((local) => names.has(local.name)),
    );
  };

/**
 * Checks that every local property has the same type in the library shape and counts the extra
 * library properties.
 */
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

/** Pairs each property of a local shape with its type. */
const localPropertiesOf =
  (checker: Checker) =>
  (symbols: readonly TypeSymbol[]): readonly LocalProperty[] =>
    pipe(
      Arr.zip(symbols, checker.getTypeOfSymbol(symbols)),
      Arr.map(([symbol, type]) => ({ name: symbol.name, type })),
    );

/** Orders matches from the closest library type, the one with fewest extra properties. */
const matchOrder = Order.mapInput(Order.Number, (match: ShapeMatch) => match.extra);

/** Reports a local shape that copies library types, advising to use or derive from them. */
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

/**
 * Lists library types a local shape copies, skipping the shape when it already derives from one.
 */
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

/** Reports a site if it has enough properties and copies a library type. */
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

/** Reports every shape in a file that copies a library type instead of using it. */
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
