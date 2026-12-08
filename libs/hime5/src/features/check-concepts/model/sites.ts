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

/**
 * A place in the code that spells out a finite set of values, with the values and the symbols it
 * derives them from.
 */
export interface ValueSite {
  readonly node: Node;
  readonly values: readonly Value[];
  readonly sources: readonly TypeSymbol[];
}

/**
 * Reads the finite values a symbol stands for, using its declared type for type declarations and
 * its value type otherwise.
 */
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

/**
 * Tells whether the expected type at an expression already restricts it to finite values, in which
 * case the expression only uses an existing set.
 */
const hasFiniteContext =
  (checker: Checker) =>
  (node: Expression): boolean =>
    Option.fromUndefinedOr(checker.getContextualType(node)).pipe(
      Option.flatMap(finiteValuesOf(checker)),
      Option.isSome,
    );

/**
 * Recognizes an array element that refers to a value by name, looking through spreads, rather than
 * writing it as a literal.
 */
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

/**
 * Tells whether an array literal is built entirely from references, so it restates no literal
 * values of its own.
 */
const namesEveryElement = (array: ArrayLiteralExpression): boolean =>
  pipe(
    array.elements,
    Arr.every((element) => isNamedValue(element)),
  );

/**
 * Reads the literal values an array literal or a schema call defines, unless its context already
 * supplies them.
 */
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

/**
 * Tells whether a union of literals picks property names of another type argument, which makes it a
 * key selection rather than a new value set.
 */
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

/**
 * Position of the type argument that a conditional alias filters, so only the later arguments count
 * as the filter.
 * @hime5 hime5.sites.filtered-type
 */
const FILTERED_TYPE = 0;

/**
 * Recognizes a type alias whose body is a conditional type, the kind used to filter one union by
 * another.
 */
const isConditionalAlias = (declaration: Node): boolean =>
  isTypeAliasDeclaration(declaration) && declaration.type.kind === SyntaxKind.ConditionalType;

/**
 * Tells whether a node is passed, directly or through its ancestors, as the filter argument of a
 * conditional type alias.
 */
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

/**
 * Tells whether a union has a template literal member, such as `${Kind}:exit`, whose values are
 * computed from other types rather than written out.
 */
const hasTemplateMember = (node: UnionTypeNode): boolean =>
  pipe(
    node.types,
    Arr.some((member) => member.kind === SyntaxKind.TemplateLiteralType),
  );

/**
 * Reads the literals of a union type node unless the union merely selects keys, filters another
 * type or computes members from a template.
 */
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

/**
 * Recognizes the expressions that can define a value set: array literals and calls such as schema
 * constructors.
 */
const isExpressionSite = (node: Node): node is ArrayLiteralExpression | CallExpression =>
  isArrayLiteralExpression(node) || isCallExpression(node);

/** Reads the value set an array literal or call defines, ignoring every other kind of node. */
const expressionSiteValuesOf =
  (checker: Checker) =>
  (node: Node): Option.Option<readonly Value[]> =>
    Option.liftPredicate(node, isExpressionSite).pipe(Option.flatMap(expressionValuesOf(checker)));

/**
 * Reads the finite values a node defines, whether it is a union type, an enum or a value
 * expression.
 */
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

/**
 * Widens a type argument to its enclosing type reference, so the referenced generic counts as a
 * source of the values.
 */
const derivationScopeOf = (node: Node): Node => {
  if (isTypeReferenceNode(node.parent)) {
    return node.parent;
  }
  return node;
};

/**
 * Lists the symbols with finite values that a site refers to, which mark the site as derived from
 * them.
 */
const sourcesOf =
  (checker: Checker) =>
  (node: Node): readonly TypeSymbol[] =>
    pipe(
      referencedSymbols(checker)(derivationScopeOf(node)),
      Arr.filter((symbol) => Option.isSome(namedValuesOf(checker)(symbol))),
    );

/**
 * Collects the innermost value sites below a node, keeping nested sites in place of the outer one.
 */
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

/** Collects every value site of the project that lies outside the owner declarations. */
export const sitesOutside =
  (checker: Checker) =>
  (project: Project, outers: readonly Node[]): readonly ValueSite[] =>
    pipe(
      project.sourceFiles,
      Arr.flatMap((sourceFile) => sitesUnder(checker)(sourceFile)),
      Arr.filter((site) => !isInsideAny(outers)(site.node)),
    );
