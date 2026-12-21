import {
  isArrayLiteralExpression,
  isExportDeclaration,
  isIdentifier,
  isImportDeclaration,
  isInterfaceDeclaration,
  isNumericLiteral,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyAssignment,
  isPropertySignatureDeclaration,
  isSatisfiesExpression,
  isStringLiteral,
  isTypeAliasDeclaration,
  isTypeLiteralNode,
  isTypeReferenceNode,
  isUnionTypeNode,
  isVariableDeclaration,
  isVariableStatement,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type { Node, SourceFile } from "@r_masseater/repo-kit/compiler";
import { problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import {
  isArrayTypeNode,
  isAsExpression,
  isFalseLiteral,
  isIndexedAccessTypeNode,
  isLiteralTypeNode,
  isNamedImports,
  isNamedTupleMember,
  isNoSubstitutionTemplateLiteral,
  isNullLiteral,
  isParenthesizedTypeNode,
  isPrefixUnaryExpression,
  isQualifiedName,
  isTrueLiteral,
  isTupleTypeNode,
  isTypeOperatorNode,
  isTypeQueryNode,
} from "tsrs/ast/is";

import { isConstList } from "./concept-tags.ts";

/** @hime5 hime5.glossary-shape.rule */
export const GLOSSARY_LITERAL_ONLY_RULE = "glossary-literal-only";

/** @hime5 hime5.glossary-shape.message */
const GLOSSARY_MESSAGE =
  "A glossary holds only exported constants made of literals, exported types made of literal types or derived from those constants, and relative imports between its own files.";

/** @hime5 hime5.glossary-shape.const-type-name */
const CONST_TYPE_NAME = "const";

/** @hime5 hime5.glossary-shape.relative-prefix */
const RELATIVE_PREFIX = ".";

/** @hime5 hime5.glossary-shape.scalar-guards */
const SCALAR_GUARDS: readonly ((node: Node) => boolean)[] = [
  isStringLiteral,
  isNumericLiteral,
  isNoSubstitutionTemplateLiteral,
  isTrueLiteral,
  isFalseLiteral,
  isNullLiteral,
];

/** @hime5 hime5.glossary-shape.plain-key-guards */
const PLAIN_KEY_GUARDS: readonly ((node: Node) => boolean)[] = [
  isIdentifier,
  isStringLiteral,
  isNumericLiteral,
];

/** @hime5 hime5.glossary-shape.rule-check */
type Rule = (node: Node) => boolean;

const isMissing = (value: unknown): boolean => Option.isNone(Option.fromUndefinedOr(value));

const holdsWhenPresent = <Value>(
  value: Value | undefined,
  check: (present: Value) => boolean,
): boolean => Option.match(Option.fromUndefinedOr(value), { onNone: () => true, onSome: check });

const matchesAny =
  (rules: readonly Rule[]) =>
  (node: Node): boolean =>
    pipe(
      rules,
      Arr.some((rule) => rule(node)),
    );

const isNegativeNumber = (node: Node): boolean =>
  isPrefixUnaryExpression(node) &&
  node.operator === SyntaxKind.MinusToken &&
  isNumericLiteral(node.operand);

const isScalarLiteral = (node: Node): boolean =>
  matchesAny(SCALAR_GUARDS)(node) || isNegativeNumber(node);

const isPlainKey = matchesAny(PLAIN_KEY_GUARDS);

const isRelativeSpecifier = (specifier: Node): boolean =>
  isStringLiteral(specifier) && Str.startsWith(RELATIVE_PREFIX)(specifier.text);

const hasExportModifier = (statement: {
  readonly modifiers?: Iterable<{ readonly kind: SyntaxKind }>;
}): boolean =>
  pipe(
    Arr.fromIterable(statement.modifiers ?? []),
    Arr.some((modifier) => modifier.kind === SyntaxKind.ExportKeyword),
  );

const isEveryOf =
  (rule: Rule) =>
  (nodes: Iterable<Node>): boolean =>
    pipe(Arr.fromIterable(nodes), Arr.every(rule));

const unwrappedMember = (node: Node): Node =>
  Option.liftPredicate(node, isNamedTupleMember).pipe(
    Option.map((member) => member.type),
    Option.getOrElse(() => node),
  );

const isLiteralTypeOf =
  (localTypes: ReadonlySet<string>) =>
  (node: Node): boolean => {
    const literal = isLiteralTypeOf(localTypes);
    const rules: readonly Rule[] = [
      (type): boolean => isLiteralTypeNode(type) && isScalarLiteral(type.literal),
      (type): boolean => isUnionTypeNode(type) && isEveryOf(literal)(type.types),
      (type): boolean => isArrayTypeNode(type) && literal(type.elementType),
      (type): boolean =>
        (isParenthesizedTypeNode(type) || isTypeOperatorNode(type)) && literal(type.type),
      (type): boolean =>
        isTupleTypeNode(type) &&
        isEveryOf((item): boolean => literal(unwrappedMember(item)))(type.elements),
      (type): boolean =>
        isIndexedAccessTypeNode(type) && literal(type.objectType) && literal(type.indexType),
      (type): boolean =>
        isTypeQueryNode(type) &&
        (isIdentifier(type.exprName) || isQualifiedName(type.exprName)) &&
        isMissing(type.typeArguments),
      (type): boolean =>
        isTypeReferenceNode(type) &&
        isIdentifier(type.typeName) &&
        isMissing(type.typeArguments) &&
        (type.typeName.text === CONST_TYPE_NAME || localTypes.has(type.typeName.text)),
      (type): boolean =>
        (isTypeLiteralNode(type) || isInterfaceDeclaration(type)) &&
        isEveryOf(
          (member): boolean =>
            isPropertySignatureDeclaration(member) &&
            isPlainKey(member.name) &&
            Option.exists(Option.fromUndefinedOr(member.type), literal),
        )(type.members),
    ];
    return matchesAny(rules)(node);
  };

const isLiteralExpressionOf =
  (localTypes: ReadonlySet<string>) =>
  (node: Node): boolean => {
    const literal = isLiteralExpressionOf(localTypes);
    const rules: readonly Rule[] = [
      isScalarLiteral,
      (expression): boolean =>
        isParenthesizedExpression(expression) && literal(expression.expression),
      (expression): boolean => isSatisfiesExpression(expression) && literal(expression.expression),
      (expression): boolean =>
        isAsExpression(expression) &&
        literal(expression.expression) &&
        isLiteralTypeOf(localTypes)(expression.type),
      (expression): boolean =>
        isArrayLiteralExpression(expression) && isEveryOf(literal)(expression.elements),
      (expression): boolean =>
        isObjectLiteralExpression(expression) &&
        isEveryOf(
          (property): boolean =>
            isPropertyAssignment(property) &&
            isPlainKey(property.name) &&
            literal(property.initializer),
        )(expression.properties),
    ];
    return matchesAny(rules)(node);
  };

const importedNamesOf = (statement: Node): readonly string[] =>
  Option.liftPredicate(statement, isImportDeclaration).pipe(
    Option.filter((declaration) => isRelativeSpecifier(declaration.moduleSpecifier)),
    Option.flatMap((declaration) => Option.fromUndefinedOr(declaration.importClause)),
    Option.map((clause) => [
      ...Option.toArray(Option.fromUndefinedOr(clause.name)),
      ...pipe(
        Option.fromUndefinedOr(clause.namedBindings),
        Option.filter(isNamedImports),
        Option.map((bindings) => Arr.fromIterable(bindings.elements)),
        Option.getOrElse((): readonly { readonly name: Node & { readonly text: string } }[] => []),
        Arr.map((element) => element.name),
      ),
    ]),
    Option.getOrElse((): readonly { readonly text: string }[] => []),
    Arr.map((name) => name.text),
  );

const declaredNamesOf = (statement: Node): readonly string[] => {
  if (isTypeAliasDeclaration(statement) || isInterfaceDeclaration(statement)) {
    return [statement.name.text];
  }
  return importedNamesOf(statement);
};

const localTypeNamesIn = (sourceFile: SourceFile): ReadonlySet<string> =>
  new Set(pipe(Arr.fromIterable(sourceFile.statements), Arr.flatMap(declaredNamesOf)));

const isLiteralConstStatement =
  (localTypes: ReadonlySet<string>) =>
  (statement: Node): boolean =>
    isVariableStatement(statement) &&
    hasExportModifier(statement) &&
    isConstList(statement.declarationList) &&
    isEveryOf(
      (declaration): boolean =>
        isVariableDeclaration(declaration) &&
        isIdentifier(declaration.name) &&
        holdsWhenPresent(declaration.type, isLiteralTypeOf(localTypes)) &&
        Option.exists(
          Option.fromUndefinedOr(declaration.initializer),
          isLiteralExpressionOf(localTypes),
        ),
    )(statement.declarationList.declarations);

const isLiteralTypeStatement =
  (localTypes: ReadonlySet<string>) =>
  (statement: Node): boolean =>
    (isTypeAliasDeclaration(statement) &&
      hasExportModifier(statement) &&
      isMissing(statement.typeParameters) &&
      isLiteralTypeOf(localTypes)(statement.type)) ||
    (isInterfaceDeclaration(statement) &&
      hasExportModifier(statement) &&
      isMissing(statement.typeParameters) &&
      isMissing(statement.heritageClauses) &&
      isLiteralTypeOf(localTypes)(statement));

const isRelativeLink = (statement: Node): boolean =>
  (isImportDeclaration(statement) && isRelativeSpecifier(statement.moduleSpecifier)) ||
  (isExportDeclaration(statement) &&
    holdsWhenPresent(statement.moduleSpecifier, isRelativeSpecifier));

export const glossaryProblemsIn = (sourceFile: SourceFile): readonly Problem[] => {
  const localTypes = localTypeNamesIn(sourceFile);
  const accepts = matchesAny([
    isRelativeLink,
    isLiteralConstStatement(localTypes),
    isLiteralTypeStatement(localTypes),
  ]);
  return pipe(
    Arr.fromIterable(sourceFile.statements),
    Arr.filter((statement) => !accepts(statement)),
    Arr.map(problemAt({ rule: GLOSSARY_LITERAL_ONLY_RULE, message: GLOSSARY_MESSAGE })),
  );
};
