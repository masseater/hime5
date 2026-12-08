import {
  isCallExpression,
  isExportDeclaration,
  isImportDeclaration,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isSignatureDeclaration,
  isSourceFile,
  isStringLiteral,
  isVariableDeclaration,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type { Checker, Node, SourceFile, StringLiteral } from "@r_masseater/repo-kit/compiler";
import {
  declarationsOf,
  descendantsOf,
  isInsideAny,
  moduleSpecifierLiteralOf,
  symbolAtLocation,
} from "@r_masseater/repo-kit/syntax";
import { finiteValuesOf } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";

/**
 * Shape of a string literal that looks like a name worth tracking, at least two identifier-like
 * characters.
 * @hime5 hime5.free-literals.name-pattern
 */
const NAME = /^[\w@.#/:$-]{2,}$/u;

/**
 * Function name of a CommonJS module load, whose argument is a module path and not a value.
 * @hime5 hime5.free-literals.require-call
 */
const REQUIRE = "require";

/** Tells whether a string literal names a module in an import, export, require or import type. */
const isModuleSpecifier = (node: StringLiteral): boolean => {
  const { parent } = node;
  return (
    isImportDeclaration(parent) ||
    isExportDeclaration(parent) ||
    parent.kind === SyntaxKind.ExternalModuleReference ||
    parent.kind === SyntaxKind.LiteralType ||
    (isCallExpression(parent) &&
      (parent.expression.kind === SyntaxKind.ImportKeyword ||
        parent.expression.getText() === REQUIRE))
  );
};

/**
 * Tells whether a node lies outside every function, so it is evaluated once when the module loads.
 */
const isModuleScope = (node: Node): boolean => {
  const { parent } = node;
  if (isSourceFile(parent)) {
    return true;
  }
  return !isSignatureDeclaration(parent) && isModuleScope(parent);
};

/** Tells whether a node is the initial value of a module-level variable. */
const isModuleConstant = (node: Node): boolean =>
  isVariableDeclaration(node.parent) &&
  node.parent.initializer === node &&
  isModuleScope(node.parent);

/**
 * Tells whether a string literal defines a value: a module constant or a property of a module-level
 * object literal.
 */
const isDefinition = (node: StringLiteral): boolean => {
  const { parent } = node;
  if (isPropertyAssignment(parent)) {
    return (
      parent.initializer === node &&
      isObjectLiteralExpression(parent.parent) &&
      isModuleConstant(parent.parent)
    );
  }
  return isModuleConstant(node);
};

/**
 * Tells whether a string literal already belongs to a finite literal type, so a type rather than a
 * free value owns it.
 */
const isTyped =
  (checker: Checker) =>
  (node: StringLiteral): boolean =>
    Option.fromUndefinedOr(checker.getContextualType(node)).pipe(
      Option.flatMap(finiteValuesOf(checker)),
      Option.isSome,
    );

/** Lists the files a source file imports, resolved through the type checker. */
const importedFilesOf =
  (checker: Checker) =>
  (sourceFile: SourceFile): readonly string[] =>
    pipe(
      sourceFile.statements,
      Arr.map(moduleSpecifierLiteralOf),
      Arr.getSomes,
      Arr.flatMap((specifier) =>
        pipe(
          symbolAtLocation(checker)(specifier),
          Option.flatMap((symbol) => Arr.head(declarationsOf(symbol))),
          Option.map((declaration) => declaration.getSourceFile().fileName),
          Option.toArray,
        ),
      ),
      Arr.dedupe,
    );

/** Collects name-like string values a file defines without a type or concept that owns them. */
const freeLiteralsIn =
  (checker: Checker) =>
  (sourceFile: SourceFile, excluded: readonly Node[]): readonly string[] =>
    pipe(
      descendantsOf(sourceFile),
      Arr.filter((node): node is StringLiteral => isStringLiteral(node)),
      Arr.filter((node) => NAME.test(node.text)),
      Arr.filter(isDefinition),
      Arr.filter((node) => !isModuleSpecifier(node)),
      Arr.filter((node) => !isInsideAny(excluded)(node) && !isTyped(checker)(node)),
      Arr.map((node) => node.text),
      Arr.dedupe,
    );

/**
 * What one file contributes to the concept check: the free values it defines and the files it
 * imports.
 */
export interface FileFacts {
  readonly file: string;
  readonly values: readonly string[];
  readonly imports: readonly string[];
}

/** Gathers the free values and imports of every source file that has any. */
export const fileFactsIn =
  (checker: Checker) =>
  (sourceFiles: readonly SourceFile[], excluded: readonly Node[]): readonly FileFacts[] =>
    pipe(
      sourceFiles,
      Arr.map((sourceFile) => ({
        file: sourceFile.fileName,
        values: freeLiteralsIn(checker)(sourceFile, excluded),
        imports: importedFilesOf(checker)(sourceFile),
      })),
      Arr.filter(
        (facts) =>
          Arr.isReadonlyArrayNonEmpty(facts.values) || Arr.isReadonlyArrayNonEmpty(facts.imports),
      ),
    );
