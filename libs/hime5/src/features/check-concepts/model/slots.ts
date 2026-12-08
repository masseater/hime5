import {
  isCallExpression,
  isNewExpression,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isSignatureDeclaration,
  isVariableDeclaration,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Declaration,
  Expression,
  ParameterDeclaration,
  PropertyDeclaration,
  PropertySignatureDeclaration,
  TypeSymbol,
  TypeNode,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import { declarationsOf, referencedSymbols } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option } from "effect";

/**
 * Declarations that can carry an explicit type annotation: parameters, variables and properties.
 */
type AnnotatedDeclaration =
  | ParameterDeclaration
  | VariableDeclaration
  | PropertySignatureDeclaration
  | PropertyDeclaration;

/**
 * Syntax kinds of the declarations that can carry a type annotation, used to narrow an arbitrary
 * declaration before reading its annotation.
 * @hime5 hime5.slots.annotated-kinds
 */
const ANNOTATED_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.Parameter,
  SyntaxKind.VariableDeclaration,
  SyntaxKind.PropertySignature,
  SyntaxKind.PropertyDeclaration,
]);

/** Narrows a declaration to one of the kinds that can carry a type annotation. */
const isAnnotated = (declaration: Declaration): declaration is AnnotatedDeclaration =>
  ANNOTATED_KINDS.has(declaration.kind);

/** Reads the type annotation written on a parameter, variable or property, if any. */
export const annotationOf = (declaration: Declaration): Option.Option<TypeNode> =>
  Option.liftPredicate(declaration, isAnnotated).pipe(
    Option.flatMap((annotated) => Option.fromUndefinedOr(annotated.type)),
  );

/**
 * Finds the parameter of the resolved call or constructor signature that receives an expression
 * passed as an argument.
 */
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
    return Option.fromUndefinedOr(checker.getResolvedSignature(call).declaration).pipe(
      Option.flatMap((handle) => Option.fromUndefinedOr(handle.resolve())),
      Option.filter(isSignatureDeclaration),
      Option.flatMap((declaration) => Arr.get(declaration.parameters, index)),
    );
  };

/**
 * Finds the property declaration in an object literal's contextual type that an expression is
 * assigned to.
 */
const propertySlot =
  (checker: Checker) =>
  (expression: Expression): Option.Option<Declaration> => {
    const assignment = expression.parent;
    if (!isPropertyAssignment(assignment) || !isObjectLiteralExpression(assignment.parent)) {
      return Option.none();
    }
    return Option.fromUndefinedOr(checker.getContextualType(assignment.parent)).pipe(
      Option.flatMap((objectType) =>
        Option.fromUndefinedOr(objectType.getProperty(assignment.name.getText())),
      ),
      Option.flatMap((property) => Arr.head(declarationsOf(property))),
    );
  };

/** Finds the variable declaration whose initializer is the expression. */
const variableSlot = (expression: Expression): Option.Option<Declaration> => {
  const declaration = expression.parent;
  if (!isVariableDeclaration(declaration) || declaration.initializer !== expression) {
    return Option.none();
  }
  return Option.some(declaration);
};

/**
 * Finds the declaration that receives an expression, trying a call argument, then an object
 * property, then a variable initializer.
 */
export const slotOf =
  (checker: Checker) =>
  (expression: Expression): Option.Option<Declaration> =>
    argumentSlot(checker)(expression).pipe(
      Option.orElse(() => propertySlot(checker)(expression)),
      Option.orElse(() => variableSlot(expression)),
    );

/**
 * Lists the type symbols an expression is expected to conform to, preferring the alias of its
 * contextual type and otherwise the types named in the annotation of the slot receiving it.
 */
export const contextSymbolsOf =
  (checker: Checker) =>
  (expression: Expression): readonly TypeSymbol[] => {
    const alias = Option.fromUndefinedOr(checker.getContextualType(expression)).pipe(
      Option.flatMap((contextual) => Option.fromUndefinedOr(contextual.getAliasSymbol())),
    );
    if (Option.isSome(alias)) {
      return [alias.value];
    }
    return slotOf(checker)(expression).pipe(
      Option.flatMap(annotationOf),
      Option.map((annotation) => referencedSymbols(checker)(annotation)),
      Option.getOrElse(() => []),
    );
  };
