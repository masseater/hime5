import {
  getJSDocTags,
  getTextOfJSDocComment,
  isIdentifier,
  isSourceFile,
  isVariableDeclaration,
  isVariableDeclarationList,
  isVariableStatement,
  SignatureKind,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Node,
  SourceFile,
  Type,
  VariableDeclaration,
  VariableDeclarationList,
} from "@r_masseater/repo-kit/compiler";
import { problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { CONCEPT_TAG } from "#/shared/lib/tool-name.ts";

/** A declaration together with the concept id its JSDoc assigns to it. */
export interface Annotated {
  readonly node: Node;
  readonly conceptId: string;
}

/**
 * JSDoc tag that marks a declaration as the owner of a concept id.
 * @hime5 hime5.concept-tags.owner-tag
 */
export const OWNER_TAG = CONCEPT_TAG;

/**
 * Rule reported for a module-scope constant that holds a value but names no concept.
 * @hime5 hime5.concept-tags.rule
 */
export const CONCEPT_TAG_RULE: RuleName = "concept-tag";

/** Reads the concept ids written in a node's JSDoc. */
export const annotationsOf = (node: Node): readonly Annotated[] =>
  pipe(
    getJSDocTags(node),
    Arr.filter((tag) => tag.tagName.text === OWNER_TAG),
    Arr.map((tag) => ({ node, conceptId: Str.trim(getTextOfJSDocComment(tag.comment) ?? "") })),
  );

/** Tells whether a declaration list was written with const. */
const isConstList = (list: VariableDeclarationList): boolean =>
  Option.fromUndefinedOr(list.getFirstToken()).pipe(
    Option.exists((token) => token.kind === SyntaxKind.ConstKeyword),
  );

/** Tells whether a declaration list is a statement at the top of a source file. */
const isModuleStatementList = (list: VariableDeclarationList): boolean =>
  isVariableStatement(list.parent) && isSourceFile(list.parent.parent);

/** Tells whether a declaration list is declared with declare, so it holds no runtime value. */
const isAmbientStatement = ({ parent }: VariableDeclarationList): boolean =>
  isVariableStatement(parent) &&
  pipe(
    Arr.fromIterable(parent.modifiers ?? []),
    Arr.some((modifier) => modifier.kind === SyntaxKind.DeclareKeyword),
  );

/** Recognizes top-level const declarations that exist at runtime. */
const isModuleConstList = (node: Node): node is VariableDeclarationList =>
  isVariableDeclarationList(node) &&
  isModuleStatementList(node) &&
  isConstList(node) &&
  !isAmbientStatement(node);

/**
 * Recognizes a single named top-level constant, the kind of declaration that must carry a concept
 * tag.
 */
export const isModuleConst = (node: Node): node is VariableDeclaration =>
  isVariableDeclaration(node) && isIdentifier(node.name) && isModuleConstList(node.parent);

/**
 * Tells whether a type can be called or constructed, which marks functions and classes rather than
 * values.
 */
const isCallable =
  (checker: Checker) =>
  (type: Type): boolean =>
    Arr.isReadonlyArrayNonEmpty(checker.getSignaturesOfType(type, SignatureKind.Call)) ||
    Arr.isReadonlyArrayNonEmpty(checker.getSignaturesOfType(type, SignatureKind.Construct));

/** Tells whether a constant holds data rather than a function, since only data names a concept. */
const holdsValue =
  (checker: Checker) =>
  (declaration: VariableDeclaration): boolean =>
    !isCallable(checker)(checker.getTypeAtLocation(declaration.name));

/** Tells whether a declaration has no concept id in its JSDoc. */
const isUntagged = (declaration: VariableDeclaration): boolean =>
  Arr.isReadonlyArrayEmpty(annotationsOf(declaration));

/**
 * Reports every top-level constant in a source file that holds a value but carries no concept tag.
 */
export const untaggedConstantsIn =
  (checker: Checker) =>
  (sourceFile: SourceFile): readonly Problem[] =>
    pipe(
      sourceFile.statements,
      Arr.fromIterable,
      Arr.filter((statement) => isVariableStatement(statement)),
      Arr.flatMap((statement) => Arr.fromIterable(statement.declarationList.declarations)),
      Arr.filter((declaration) => isModuleConst(declaration)),
      Arr.filter((declaration) => isUntagged(declaration) && holdsValue(checker)(declaration)),
      Arr.map((declaration) =>
        problemAt({
          rule: CONCEPT_TAG_RULE,
          message: `${declaration.name.getText()} holds a value, so it names a concept. Write the concept id above it as /** @${OWNER_TAG} <concept-id> */, and reuse the id of the concept it already belongs to when there is one.`,
        })(declaration),
      ),
    );
