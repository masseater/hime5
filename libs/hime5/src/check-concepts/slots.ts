import {
  isArrowFunction,
  isBinaryExpression,
  isCallExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isNewExpression,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyAssignment,
  isReturnStatement,
  isSatisfiesExpression,
  isSignatureDeclaration,
  isSourceFile,
  isVariableDeclaration,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type {
  ArrowFunction,
  Checker,
  Declaration,
  Expression,
  FunctionDeclaration,
  FunctionExpression,
  Node,
  ParameterDeclaration,
  PropertyDeclaration,
  PropertySignatureDeclaration,
  Type,
  TypeNode,
  TypeSymbol,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import {
  declarationsOf,
  referencedSymbols,
  symbolAt,
  uniqueByReference,
} from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, pipe } from "effect";
import type { MethodDeclaration } from "tsrs/ast";
import {
  isCaseClause,
  isConditionalExpression,
  isMethodDeclaration,
  isSwitchStatement,
} from "tsrs/ast/is";

/** @hime5 hime5.slots.annotated-declaration */
type AnnotatedDeclaration =
  | ParameterDeclaration
  | VariableDeclaration
  | PropertySignatureDeclaration
  | PropertyDeclaration;

/** @hime5 hime5.slots.function-like */
type FunctionLike = FunctionDeclaration | FunctionExpression | ArrowFunction | MethodDeclaration;

/** @hime5 hime5.slots.expected-context */
export interface ExpectedContext {
  readonly type: Type;
  readonly symbols: readonly TypeSymbol[];
}

/** @hime5 hime5.slots.annotated-kinds */
const ANNOTATED_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.Parameter,
  SyntaxKind.VariableDeclaration,
  SyntaxKind.PropertySignature,
  SyntaxKind.PropertyDeclaration,
]);

/** @hime5 hime5.slots.equality-operators */
const EQUALITY_OPERATORS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.EqualsEqualsEqualsToken,
  SyntaxKind.ExclamationEqualsEqualsToken,
  SyntaxKind.EqualsEqualsToken,
  SyntaxKind.ExclamationEqualsToken,
]);

const isAnnotated = (declaration: Declaration): declaration is AnnotatedDeclaration =>
  ANNOTATED_KINDS.has(declaration.kind);

const isFunctionLike = (node: Node): node is FunctionLike =>
  isFunctionDeclaration(node) ||
  isFunctionExpression(node) ||
  isArrowFunction(node) ||
  isMethodDeclaration(node);

export const annotationOf = (declaration: Declaration): Option.Option<TypeNode> =>
  Option.liftPredicate(declaration, isAnnotated).pipe(
    Option.flatMap((annotated) => Option.fromUndefinedOr(annotated.type)),
  );

const resolvedSignatureOf = (
  checker: Checker,
  call: Parameters<typeof checker.getResolvedSignature> extends readonly [infer Call, ...unknown[]]
    ? Call
    : never,
): Option.Option<Declaration> =>
  Option.fromUndefinedOr(checker.getResolvedSignature(call).declaration).pipe(
    Option.flatMap((handle) => Option.fromUndefinedOr(handle.resolve())),
  );

const argumentSlot =
  (checker: Checker) =>
  (expression: Expression): Option.Option<Declaration> => {
    const call = expression.parent;
    if (!isCallExpression(call) && !isNewExpression(call)) {
      return Option.none();
    }
    const { arguments: listed } = call;
    const callArguments: readonly Expression[] = listed ?? [];
    const index = callArguments.indexOf(expression);
    return resolvedSignatureOf(checker, call).pipe(
      Option.filter(isSignatureDeclaration),
      Option.flatMap((declaration) => Arr.get(declaration.parameters, index)),
    );
  };

const propertySlot =
  (checker: Checker) =>
  (expression: Expression): Option.Option<Declaration> => {
    const assignment = expression.parent;
    if (!isPropertyAssignment(assignment) || !isObjectLiteralExpression(assignment.parent)) {
      return Option.none();
    }
    return Option.fromUndefinedOr(checker.getContextualType(assignment.parent)).pipe(
      Option.flatMap((objectType) =>
        Option.fromUndefinedOr(checker.getPropertyOfType(objectType, assignment.name.getText())),
      ),
      Option.flatMap((property) => Arr.head(declarationsOf(property))),
    );
  };

const variableSlot = (expression: Expression): Option.Option<Declaration> => {
  const declaration = expression.parent;
  if (!isVariableDeclaration(declaration) || declaration.initializer !== expression) {
    return Option.none();
  }
  return Option.some(declaration);
};

export const slotOf =
  (checker: Checker) =>
  (expression: Expression): Option.Option<Declaration> =>
    argumentSlot(checker)(expression).pipe(
      Option.orElse(() => propertySlot(checker)(expression)),
      Option.orElse(() => variableSlot(expression)),
    );

const unwrapExpressionContext = (node: Node): Node => {
  const { parent } = node;
  if (isParenthesizedExpression(parent)) {
    return unwrapExpressionContext(parent);
  }
  if (isConditionalExpression(parent) && (parent.whenTrue === node || parent.whenFalse === node)) {
    return unwrapExpressionContext(parent);
  }
  return node;
};

const enclosingFunctionOf = (node: Node): Option.Option<FunctionLike> => {
  if (isFunctionLike(node)) {
    return Option.some(node);
  }
  if (isSourceFile(node)) {
    return Option.none();
  }
  return enclosingFunctionOf(node.parent);
};

const returnAnnotationOf = (expression: Expression): Option.Option<TypeNode> => {
  const outer = unwrapExpressionContext(expression);
  const { parent } = outer;
  if (isArrowFunction(parent) && parent.body === outer) {
    return Option.fromUndefinedOr(parent.type);
  }
  if (isReturnStatement(parent) && parent.expression === outer) {
    return enclosingFunctionOf(parent.parent).pipe(
      Option.flatMap((fn) => Option.fromUndefinedOr(fn.type)),
    );
  }
  return Option.none();
};

const satisfiesAnnotationOf = (expression: Expression): Option.Option<TypeNode> => {
  const outer = unwrapExpressionContext(expression);
  const { parent } = outer;
  if (isSatisfiesExpression(parent) && parent.expression === outer) {
    return Option.some(parent.type);
  }
  return Option.none();
};

/** @hime5 hime5.slots.value-parent-kinds */
const VALUE_PARENT_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.ReturnStatement,
  SyntaxKind.ArrayLiteralExpression,
  SyntaxKind.ConditionalExpression,
  SyntaxKind.ParenthesizedExpression,
  SyntaxKind.ArrowFunction,
  SyntaxKind.JsxExpression,
]);

const isCallArgument = (node: Node, parent: Node): boolean =>
  (isCallExpression(parent) || isNewExpression(parent)) && parent.expression !== node;

const isInitializer = (node: Node, parent: Node): boolean =>
  (isPropertyAssignment(parent) || isVariableDeclaration(parent)) && parent.initializer === node;

const isBinaryValue = (node: Node, parent: Node): boolean =>
  isBinaryExpression(parent) &&
  (parent.right === node ||
    (parent.left === node && EQUALITY_OPERATORS.has(parent.operatorToken.kind)));

const isCaseExpression = (node: Node, parent: Node): boolean =>
  isCaseClause(parent) && parent.expression === node;

const isSatisfiesValue = (node: Node, parent: Node): boolean =>
  isSatisfiesExpression(parent) && parent.expression === node;

/** @hime5 hime5.slots.value-slots */
const VALUE_SLOTS = [
  isCallArgument,
  isInitializer,
  isBinaryValue,
  isCaseExpression,
  isSatisfiesValue,
];

export const isValuePosition = (node: Node): boolean => {
  const { parent } = node;
  return (
    VALUE_PARENT_KINDS.has(parent.kind) ||
    pipe(
      VALUE_SLOTS,
      Arr.some((isSlot) => isSlot(node, parent)),
    )
  );
};

const comparisonPeerOf = (expression: Expression): Option.Option<Expression> => {
  const { parent } = expression;
  if (isBinaryExpression(parent) && EQUALITY_OPERATORS.has(parent.operatorToken.kind)) {
    if (parent.left === expression) {
      return Option.some(parent.right);
    }
    return Option.some(parent.left);
  }
  if (isCaseClause(parent) && parent.expression === expression) {
    const switchStatement = parent.parent.parent;
    if (isSwitchStatement(switchStatement)) {
      return Option.some(switchStatement.expression);
    }
  }
  return Option.none();
};

const expressionSymbolsOf =
  (checker: Checker) =>
  (expression: Expression): readonly TypeSymbol[] => {
    const type = checker.getTypeAtLocation(expression);
    const alias = Option.toArray(Option.fromUndefinedOr(type.getAliasSymbol()));
    if (isCallExpression(expression)) {
      const returnSymbols = resolvedSignatureOf(checker, expression).pipe(
        Option.filter(isSignatureDeclaration),
        Option.flatMap((declaration) => Option.fromUndefinedOr(declaration.type)),
        Option.map((returnType) => referencedSymbols(checker)(returnType)),
        Option.getOrElse(() => []),
      );
      return uniqueByReference([...alias, ...returnSymbols]);
    }
    const annotated = symbolAt(checker)(expression).pipe(
      Option.map((symbol) =>
        pipe(
          declarationsOf(symbol),
          Arr.flatMap((declaration) => Option.toArray(annotationOf(declaration))),
          Arr.flatMap((annotation) => referencedSymbols(checker)(annotation)),
        ),
      ),
      Option.getOrElse(() => []),
    );
    return uniqueByReference([...alias, ...annotated]);
  };

const slotSymbolsOf =
  (checker: Checker) =>
  (expression: Expression): readonly TypeSymbol[] => {
    const direct = slotOf(checker)(expression).pipe(
      Option.flatMap(annotationOf),
      Option.map((annotation) => referencedSymbols(checker)(annotation)),
      Option.getOrElse(() => []),
    );
    const satisfies = satisfiesAnnotationOf(expression).pipe(
      Option.map((annotation) => referencedSymbols(checker)(annotation)),
      Option.getOrElse(() => []),
    );
    const returned = returnAnnotationOf(expression).pipe(
      Option.map((annotation) => referencedSymbols(checker)(annotation)),
      Option.getOrElse(() => []),
    );
    return uniqueByReference([...direct, ...satisfies, ...returned]);
  };

export const expectedContextOf =
  (checker: Checker) =>
  (expression: Expression): Option.Option<ExpectedContext> => {
    const peer = comparisonPeerOf(expression);
    if (Option.isSome(peer)) {
      return Option.some({
        type: checker.getTypeAtLocation(peer.value),
        symbols: expressionSymbolsOf(checker)(peer.value),
      });
    }
    const contextual = Option.fromUndefinedOr(checker.getContextualType(expression));
    if (Option.isSome(contextual)) {
      const alias = Option.toArray(Option.fromUndefinedOr(contextual.value.getAliasSymbol()));
      return Option.some({
        type: contextual.value,
        symbols: uniqueByReference([...alias, ...slotSymbolsOf(checker)(expression)]),
      });
    }
    return satisfiesAnnotationOf(expression).pipe(
      Option.map((typeNode) => ({
        type: checker.getTypeFromTypeNode(typeNode),
        symbols: referencedSymbols(checker)(typeNode),
      })),
    );
  };
