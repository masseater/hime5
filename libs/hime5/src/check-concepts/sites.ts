import {
  isArrayLiteralExpression,
  isCallExpression,
  isElementAccessExpression,
  isEnumDeclaration,
  isIdentifier,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSatisfiesExpression,
  isSpreadElement,
  isTypeAliasDeclaration,
  isTypeReferenceNode,
  isUnionTypeNode,
  isVariableDeclaration,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type {
  ArrayLiteralExpression,
  CallExpression,
  Checker,
  Expression,
  Node,
  TypeNode,
  TypeSymbol,
  UnionTypeNode,
} from "@r_masseater/repo-kit/compiler";
import type { Project } from "@r_masseater/repo-kit/project";
import {
  childrenOf,
  declarationsOf,
  propertyNamesOf,
  referencedSymbols,
  symbolAtLocation,
} from "@r_masseater/repo-kit/syntax";
import {
  finiteValuesOf,
  isSubsetOf,
  literalUnionOf,
  objectValuesOf,
  schemaTypeOf,
} from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { ObjectLiteralExpression } from "tsrs/ast";
import {
  isAsExpression,
  isIndexedAccessTypeNode,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isTypeAssertion,
} from "tsrs/ast/is";

import { annotationsOf, isModuleConst, isModuleType } from "./concept-tags.ts";
import type { ConceptTargetNode } from "./concept-tags.ts";
import { isSchemaCallWithValues, symbolSourceValuesOf } from "./const-values.ts";
import { validDistinctReasonOf } from "./distinct-tags.ts";

/** @hime5 hime5.sites.value-site */
export interface ValueSite {
  readonly node: Node;
  readonly values: readonly Value[];
  readonly sources: readonly TypeSymbol[];
  readonly declarationKey: Option.Option<string>;
  readonly conceptId: Option.Option<string>;
  readonly distinctReason: Option.Option<string>;
}

/** @hime5 hime5.sites.enclosing-concept */
interface EnclosingConcept {
  readonly declarationKey: string;
  readonly conceptId: Option.Option<string>;
  readonly distinctReason: Option.Option<string>;
}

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

const namesEveryProperty = (object: ObjectLiteralExpression): boolean =>
  pipe(
    object.properties,
    Arr.every((property) => {
      if (isShorthandPropertyAssignment(property)) {
        return true;
      }
      if (isSpreadAssignment(property)) {
        return isNamedValue(property.expression);
      }
      return isPropertyAssignment(property) && isNamedValue(property.initializer);
    }),
  );

const climbWrapperParent = (node: Node): Node => {
  const { parent } = node;
  if (
    isAsExpression(parent) ||
    isParenthesizedExpression(parent) ||
    isTypeAssertion(parent) ||
    isSatisfiesExpression(parent)
  ) {
    return climbWrapperParent(parent);
  }
  return node;
};

const isConstInitializerObject = (node: ObjectLiteralExpression): boolean => {
  const outer = climbWrapperParent(node);
  return isVariableDeclaration(outer.parent) && outer.parent.initializer === outer;
};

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
    if (isObjectLiteralExpression(node)) {
      return Option.liftPredicate(
        node,
        (object) => isConstInitializerObject(object) && !namesEveryProperty(object),
      ).pipe(Option.flatMap(() => objectValuesOf(checker)(type)));
    }
    return schemaTypeOf(checker)(type).pipe(
      Option.flatMap(literalUnionOf),
      Option.filter((values) => isSchemaCallWithValues(checker)(node, values)),
    );
  };

const keyedTypesOf = (node: UnionTypeNode): readonly TypeNode[] => {
  const { parent } = node;
  if (isIndexedAccessTypeNode(parent) && parent.indexType === node) {
    return [parent.objectType];
  }
  if (!isTypeReferenceNode(parent)) {
    return [];
  }
  const typeArguments: readonly TypeNode[] = parent.typeArguments ?? [];
  return pipe(
    typeArguments,
    Arr.filter((argument) => argument !== node),
  );
};

const selectsKeys =
  (checker: Checker) =>
  (node: UnionTypeNode, values: readonly Value[]): boolean =>
    pipe(
      keyedTypesOf(node),
      Arr.some((keyed) =>
        isSubsetOf(values, propertyNamesOf(checker)(checker.getTypeFromTypeNode(keyed))),
      ),
    );

/** @hime5 hime5.sites.filtered-type */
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

export const isExpressionSite = (
  node: Node,
): node is ArrayLiteralExpression | ObjectLiteralExpression | CallExpression =>
  isArrayLiteralExpression(node) || isObjectLiteralExpression(node) || isCallExpression(node);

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
      Arr.filter((symbol) => Option.isSome(symbolSourceValuesOf(checker)(symbol))),
    );

const climbChainedCall = (node: Node): Node => {
  const outer = climbWrapperParent(node);
  const { parent } = outer;
  if (
    isPropertyAccessExpression(parent) &&
    parent.expression === outer &&
    isCallExpression(parent.parent) &&
    parent.parent.expression === parent
  ) {
    return climbChainedCall(parent.parent);
  }
  return outer;
};

const enclosingConceptOf = (node: Node): Option.Option<EnclosingConcept> => {
  const outer = climbChainedCall(node);
  return Option.liftPredicate(
    outer.parent,
    (candidate): candidate is ConceptTargetNode =>
      (isModuleConst(candidate) && candidate.initializer === outer) ||
      (isModuleType(candidate) && isTypeAliasDeclaration(candidate) && candidate.type === outer),
  ).pipe(
    Option.map((declaration) => {
      const declarationKey = `${declaration.getSourceFile().fileName}#${declaration.name.getText()}`;
      const conceptId = Arr.head(annotationsOf(declaration)).pipe(
        Option.filter(
          ({ conceptId: id, description }) => Str.isNonEmpty(id) && Str.isEmpty(description),
        ),
        Option.map(({ conceptId: id }) => id),
      );
      return {
        declarationKey,
        conceptId,
        distinctReason: validDistinctReasonOf(declaration),
      };
    }),
  );
};

const buildSite =
  (checker: Checker) =>
  (node: Node, values: readonly Value[]): ValueSite => {
    const enclosing = enclosingConceptOf(node);
    return {
      node,
      values,
      sources: sourcesOf(checker)(node),
      declarationKey: enclosing.pipe(Option.map((found) => found.declarationKey)),
      conceptId: enclosing.pipe(Option.flatMap((found) => found.conceptId)),
      distinctReason: enclosing.pipe(Option.flatMap((found) => found.distinctReason)),
    };
  };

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
      Option.map((values) => buildSite(checker)(node, values)),
      Option.toArray,
    );
  };

export const sitesIn =
  (checker: Checker) =>
  (project: Project): readonly ValueSite[] =>
    pipe(
      project.sourceFiles,
      Arr.flatMap((sourceFile) => sitesUnder(checker)(sourceFile)),
    );
