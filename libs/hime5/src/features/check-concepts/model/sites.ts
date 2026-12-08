import {
  isArrayLiteralExpression,
  isCallExpression,
  isElementAccessExpression,
  isEnumDeclaration,
  isIdentifier,
  isPropertyAccessExpression,
  isSpreadElement,
  isTypeAliasDeclaration,
  isTypeReferenceNode,
  isUnionTypeNode,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type {
  ArrayLiteralExpression,
  CallExpression,
  Checker,
  Expression,
  Node,
  TypeSymbol,
  TypeNode,
  UnionTypeNode,
} from "@r_masseater/repo-kit/compiler";
import type { Project } from "@r_masseater/repo-kit/project";
import {
  childrenOf,
  isInsideAny,
  declarationsOf,
  isTypeDeclaration,
  propertyNamesOf,
  referencedSymbols,
  symbolAtLocation,
} from "@r_masseater/repo-kit/syntax";
import {
  finiteValuesOf,
  isSubsetOf,
  literalUnionOf,
  schemaTypeOf,
} from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";

export interface ValueSite {
  readonly node: Node;
  readonly values: readonly Value[];
  readonly sources: readonly TypeSymbol[];
}

const namedValuesOf =
  (checker: Checker) =>
  (symbol: TypeSymbol): Option.Option<readonly Value[]> => {
    if (
      pipe(
        declarationsOf(symbol),
        Arr.some((declaration) => isTypeDeclaration(declaration)),
      )
    ) {
      return finiteValuesOf(checker)(checker.getDeclaredTypeOfSymbol(symbol));
    }
    return finiteValuesOf(checker)(checker.getTypeOfSymbol(symbol));
  };

const hasFiniteContext =
  (checker: Checker) =>
  (node: Expression): boolean =>
    Option.fromUndefinedOr(checker.getContextualType(node)).pipe(
      Option.flatMap(finiteValuesOf(checker)),
      Option.isSome,
    );

const isNamedValue = (element: Expression): boolean => {
  if (isSpreadElement(element)) {
    return isNamedValue(element.expression);
  }
  return (
    isIdentifier(element) ||
    isPropertyAccessExpression(element) ||
    isElementAccessExpression(element)
  );
};

const namesEveryElement = (array: ArrayLiteralExpression): boolean =>
  pipe(
    array.elements,
    Arr.every((element) => isNamedValue(element)),
  );

const expressionValuesOf =
  (checker: Checker) =>
  (node: Expression): Option.Option<readonly Value[]> => {
    if (hasFiniteContext(checker)(node)) {
      return Option.none();
    }
    const type = checker.getTypeAtLocation(node);
    if (isArrayLiteralExpression(node)) {
      return Option.liftPredicate(node, (array) => !namesEveryElement(array)).pipe(
        Option.flatMap(() => finiteValuesOf(checker)(type)),
      );
    }
    return schemaTypeOf(checker)(type).pipe(Option.flatMap(literalUnionOf));
  };

const selectsKeys =
  (checker: Checker) =>
  (node: UnionTypeNode, values: readonly Value[]): boolean => {
    const { parent } = node;
    if (!isTypeReferenceNode(parent)) {
      return false;
    }
    const typeArguments: readonly TypeNode[] = parent.typeArguments ?? [];
    return pipe(
      typeArguments,
      Arr.filter((argument) => argument !== node),
      Arr.some((argument) =>
        isSubsetOf(values, propertyNamesOf(checker)(checker.getTypeFromTypeNode(argument))),
      ),
    );
  };

/** @hime5 hime5.sites.filtered-type Position of the type argument that a conditional alias filters, so only the later arguments count as the filter. */
const FILTERED_TYPE = 0;

const isConditionalAlias = (declaration: Node): boolean =>
  isTypeAliasDeclaration(declaration) && declaration.type.kind === SyntaxKind.ConditionalType;

const filtersBy =
  (checker: Checker) =>
  (node: Node): boolean => {
    const { parent } = node;
    const filtering =
      isTypeReferenceNode(parent) &&
      Arr.findFirstIndex(parent.typeArguments ?? [], (argument) => argument === node).pipe(
        Option.exists((position) => position > FILTERED_TYPE),
      ) &&
      symbolAtLocation(checker)(parent.typeName).pipe(
        Option.map(declarationsOf),
        Option.exists(Arr.some(isConditionalAlias)),
      );
    return filtering || (parent.kind !== SyntaxKind.SourceFile && filtersBy(checker)(parent));
  };

const hasTemplateMember = (node: UnionTypeNode): boolean =>
  pipe(
    node.types,
    Arr.some((member) => member.kind === SyntaxKind.TemplateLiteralType),
  );

const unionValuesOf =
  (checker: Checker) =>
  (node: UnionTypeNode): Option.Option<readonly Value[]> =>
    literalUnionOf(checker.getTypeFromTypeNode(node)).pipe(
      Option.filter(
        (values) =>
          !hasTemplateMember(node) &&
          !selectsKeys(checker)(node, values) &&
          !filtersBy(checker)(node),
      ),
    );

const isExpressionSite = (node: Node): node is ArrayLiteralExpression | CallExpression =>
  isArrayLiteralExpression(node) || isCallExpression(node);

const expressionSiteValuesOf =
  (checker: Checker) =>
  (node: Node): Option.Option<readonly Value[]> =>
    Option.liftPredicate(node, isExpressionSite).pipe(Option.flatMap(expressionValuesOf(checker)));

const siteValuesOf =
  (checker: Checker) =>
  (node: Node): Option.Option<readonly Value[]> => {
    if (isUnionTypeNode(node)) {
      return unionValuesOf(checker)(node);
    }
    if (isEnumDeclaration(node)) {
      return literalUnionOf(checker.getTypeAtLocation(node.name));
    }
    return expressionSiteValuesOf(checker)(node);
  };

const derivationScopeOf = (node: Node): Node => {
  if (isTypeReferenceNode(node.parent)) {
    return node.parent;
  }
  return node;
};

const sourcesOf =
  (checker: Checker) =>
  (node: Node): readonly TypeSymbol[] =>
    pipe(
      referencedSymbols(checker)(derivationScopeOf(node)),
      Arr.filter((symbol) => Option.isSome(namedValuesOf(checker)(symbol))),
    );

export const sitesUnder =
  (checker: Checker) =>
  (node: Node): readonly ValueSite[] => {
    const nested = pipe(
      childrenOf(node),
      Arr.flatMap((child) => sitesUnder(checker)(child)),
    );
    if (Arr.isReadonlyArrayNonEmpty(nested)) {
      return nested;
    }
    return siteValuesOf(checker)(node).pipe(
      Option.map((values) => ({ node, values, sources: sourcesOf(checker)(node) })),
      Option.toArray,
    );
  };

export const sitesOutside =
  (checker: Checker) =>
  (project: Project, outers: readonly Node[]): readonly ValueSite[] =>
    pipe(
      project.sourceFiles,
      Arr.flatMap((sourceFile) => sitesUnder(checker)(sourceFile)),
      Arr.filter((site) => !isInsideAny(outers)(site.node)),
    );
