import {
  isArrayLiteralExpression,
  isCallExpression,
  isElementAccessExpression,
  isFunctionDeclaration,
  isModuleDeclaration,
  isNumericLiteral,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isSatisfiesExpression,
  isSignatureDeclaration,
  isSourceFile,
  isStringLiteral,
  isVariableDeclaration,
  SignatureKind,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Declaration,
  Expression,
  Node,
  Type,
  TypeSymbol,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import {
  declarationsOf,
  descendantsOf,
  isTypeDeclaration,
  propertyNamesOf,
  referencedSymbols,
} from "@r_masseater/repo-kit/syntax";
import {
  finiteOrObjectValuesOf,
  finiteValuesOf,
  literalUnionOf,
  objectValuesOf,
  schemaTypeOf,
  valueKey,
} from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";
import { isAsExpression, isPrefixUnaryExpression, isTypeAssertion } from "tsrs/ast/is";

/** @hime5 hime5.const-values.first-parameter */
const FIRST_PARAMETER = 0;

/** @hime5 hime5.const-values.has-method */
const HAS_METHOD = "has";

/** @hime5 hime5.const-values.size-property */
const SIZE_PROPERTY = "size";

/** @hime5 hime5.const-values.get-method */
const GET_METHOD = "get";

/** @hime5 hime5.const-values.max-object-owner-properties */
const MAX_OBJECT_OWNER_PROPERTIES = 64;

/** @hime5 hime5.const-values.symbol-values-cache */
const symbolValuesCache = new WeakMap<Checker, Map<TypeSymbol, Option.Option<readonly Value[]>>>();

export const unwrapValueExpression = (expression: Expression): Expression => {
  if (
    isAsExpression(expression) ||
    isParenthesizedExpression(expression) ||
    isTypeAssertion(expression) ||
    isSatisfiesExpression(expression)
  ) {
    return unwrapValueExpression(expression.expression);
  }
  return expression;
};

const isSignedOperand = (node: Node): boolean =>
  isPrefixUnaryExpression(node.parent) &&
  node.parent.operand === node &&
  (node.parent.operator === SyntaxKind.MinusToken || node.parent.operator === SyntaxKind.PlusToken);

const signedNumericValueOf = (node: Node): Option.Option<Value> => {
  if (!isPrefixUnaryExpression(node) || !isNumericLiteral(node.operand)) {
    return Option.none();
  }
  if (node.operator === SyntaxKind.MinusToken) {
    return Option.some(-Number(node.operand.text));
  }
  if (node.operator === SyntaxKind.PlusToken) {
    return Option.some(Number(node.operand.text));
  }
  return Option.none();
};

export const literalValueAt = (node: Node): Option.Option<Value> => {
  if (isStringLiteral(node)) {
    return Option.some(node.text);
  }
  if (isNumericLiteral(node)) {
    if (isSignedOperand(node)) {
      return Option.none();
    }
    return Option.some(Number(node.text));
  }
  return signedNumericValueOf(node);
};

const isIndexArgument = (node: Node): boolean =>
  isElementAccessExpression(node.parent) && node.parent.argumentExpression === node;

export const spelledValueKeysIn = (root: Node): ReadonlySet<string> => {
  const allNodes = Arr.prepend(descendantsOf(root), root);
  const keys = pipe(
    allNodes,
    Arr.filter((node) => !isIndexArgument(node)),
    Arr.flatMap((node) => Option.toArray(literalValueAt(node))),
    Arr.map(valueKey),
  );
  return new Set(keys);
};

const hasProperty = (checker: Checker, type: Type, name: string): boolean =>
  Option.isSome(Option.fromUndefinedOr(checker.getPropertyOfType(type, name)));

const setElementValuesOf =
  (checker: Checker) =>
  (type: Type): Option.Option<readonly Value[]> => {
    if (
      type.isUnionType() ||
      checker.isArrayLikeType(type) ||
      !hasProperty(checker, type, SIZE_PROPERTY) ||
      hasProperty(checker, type, GET_METHOD)
    ) {
      return Option.none();
    }
    return Option.fromUndefinedOr(checker.getPropertyOfType(type, HAS_METHOD)).pipe(
      Option.flatMap((hasSymbol) =>
        Arr.head(
          checker.getSignaturesOfType(checker.getTypeOfSymbol(hasSymbol), SignatureKind.Call),
        ),
      ),
      Option.map((signature) => checker.getParameterType(signature, FIRST_PARAMETER)),
      Option.flatMap(literalUnionOf),
    );
  };

const boundedObjectValuesOf =
  (checker: Checker) =>
  (type: Type): Option.Option<readonly Value[]> => {
    if (checker.getPropertiesOfType(type).length > MAX_OBJECT_OWNER_PROPERTIES) {
      return Option.none();
    }
    return objectValuesOf(checker)(type);
  };

export const containerValuesOf =
  (checker: Checker) =>
  (type: Type): Option.Option<readonly Value[]> =>
    finiteValuesOf(checker)(type).pipe(
      Option.orElse(() => setElementValuesOf(checker)(type)),
      Option.orElse(() => boundedObjectValuesOf(checker)(type)),
    );

const canHoldValueSet = (declarations: readonly Declaration[]): boolean =>
  Arr.isReadonlyArrayNonEmpty(declarations) &&
  !pipe(
    declarations,
    Arr.some(
      (declaration) =>
        isSourceFile(declaration) ||
        isModuleDeclaration(declaration) ||
        isFunctionDeclaration(declaration) ||
        isSignatureDeclaration(declaration),
    ),
  ) &&
  pipe(
    declarations,
    Arr.some((declaration) => isTypeDeclaration(declaration) || isVariableDeclaration(declaration)),
  );

const objectValuesAndKeysOf =
  (checker: Checker) =>
  (type: Type): Option.Option<readonly Value[]> =>
    boundedObjectValuesOf(checker)(type).pipe(
      Option.map((values) =>
        Arr.dedupeWith(
          [...values, ...propertyNamesOf(checker)(type)],
          (left, right) => valueKey(left) === valueKey(right),
        ),
      ),
    );

const computeSymbolSourceValues =
  (checker: Checker) =>
  (symbol: TypeSymbol): Option.Option<readonly Value[]> => {
    const declarations = declarationsOf(symbol);
    if (!canHoldValueSet(declarations)) {
      return Option.none();
    }
    if (pipe(declarations, Arr.some(isTypeDeclaration))) {
      return finiteValuesOf(checker)(checker.getDeclaredTypeOfSymbol(symbol));
    }
    const type = checker.getTypeOfSymbol(symbol);
    return finiteValuesOf(checker)(type).pipe(
      Option.orElse(() => setElementValuesOf(checker)(type)),
      Option.orElse(() => objectValuesAndKeysOf(checker)(type)),
    );
  };

export const symbolSourceValuesOf =
  (checker: Checker) =>
  (symbol: TypeSymbol): Option.Option<readonly Value[]> => {
    const cache = symbolValuesCache.getOrInsertComputed(
      checker,
      () => new Map<TypeSymbol, Option.Option<readonly Value[]>>(),
    );
    return cache.getOrInsertComputed(symbol, computeSymbolSourceValues(checker));
  };

export const isSchemaCallWithValues =
  (checker: Checker) =>
  (node: Expression, values: readonly Value[]): boolean => {
    const spelled = spelledValueKeysIn(node);
    if (
      pipe(
        values,
        Arr.some((value) => spelled.has(valueKey(value))),
      )
    ) {
      return true;
    }
    return pipe(
      referencedSymbols(checker)(node),
      Arr.some((symbol) => Option.isSome(symbolSourceValuesOf(checker)(symbol))),
    );
  };

export const declaredConstValuesOf =
  (checker: Checker) =>
  (declaration: VariableDeclaration): Option.Option<readonly Value[]> => {
    const type = checker.getTypeAtLocation(declaration.name);
    if (declaration.getSourceFile().isDeclarationFile) {
      return finiteOrObjectValuesOf(checker)(type);
    }
    return Option.fromUndefinedOr(declaration.initializer).pipe(
      Option.map(unwrapValueExpression),
      Option.flatMap((init) => {
        if (isArrayLiteralExpression(init)) {
          return finiteValuesOf(checker)(type);
        }
        if (isObjectLiteralExpression(init)) {
          return boundedObjectValuesOf(checker)(type);
        }
        if (isCallExpression(init)) {
          return schemaTypeOf(checker)(type).pipe(
            Option.flatMap(literalUnionOf),
            Option.filter((values) => isSchemaCallWithValues(checker)(init, values)),
          );
        }
        return Option.none();
      }),
    );
  };
