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

export interface Annotated {
  readonly node: Node;
  readonly conceptId: string;
  readonly description: string;
}

/** @hime5 hime5.concept-tags.owner-tag JSDoc tag that marks a declaration as the owner of a concept id. */
export const OWNER_TAG = CONCEPT_TAG;

/** @hime5 hime5.concept-tags.rule Rule reported for a module-scope constant that holds a value but names no concept. */
export const CONCEPT_TAG_RULE: RuleName = "concept-tag";

/** @hime5 hime5.concept-tags.word-gap The whitespace between the concept id and the words of its description. */
const WORD_GAP = /\s+/u;

const annotationOf = (node: Node, text: string): Annotated => {
  const [conceptId, ...words] = Str.split(Str.trim(text), WORD_GAP);
  return { node, conceptId, description: Arr.join(words, " ") };
};

export const annotationsOf = (node: Node): readonly Annotated[] =>
  pipe(
    getJSDocTags(node),
    Arr.filter((tag) => tag.tagName.text === OWNER_TAG),
    Arr.map((tag) => annotationOf(node, getTextOfJSDocComment(tag.comment) ?? "")),
  );

const isConstList = (list: VariableDeclarationList): boolean =>
  Option.fromUndefinedOr(list.getFirstToken()).pipe(
    Option.exists((token) => token.kind === SyntaxKind.ConstKeyword),
  );

const isModuleStatementList = (list: VariableDeclarationList): boolean =>
  isVariableStatement(list.parent) && isSourceFile(list.parent.parent);

const isAmbientStatement = ({ parent }: VariableDeclarationList): boolean =>
  isVariableStatement(parent) &&
  pipe(
    Arr.fromIterable(parent.modifiers ?? []),
    Arr.some((modifier) => modifier.kind === SyntaxKind.DeclareKeyword),
  );

const isModuleConstList = (node: Node): node is VariableDeclarationList =>
  isVariableDeclarationList(node) &&
  isModuleStatementList(node) &&
  isConstList(node) &&
  !isAmbientStatement(node);

export const isModuleConst = (node: Node): node is VariableDeclaration =>
  isVariableDeclaration(node) && isIdentifier(node.name) && isModuleConstList(node.parent);

const isCallable =
  (checker: Checker) =>
  (type: Type): boolean =>
    Arr.isReadonlyArrayNonEmpty(checker.getSignaturesOfType(type, SignatureKind.Call)) ||
    Arr.isReadonlyArrayNonEmpty(checker.getSignaturesOfType(type, SignatureKind.Construct));

const holdsValue =
  (checker: Checker) =>
  (declaration: VariableDeclaration): boolean =>
    !isCallable(checker)(checker.getTypeAtLocation(declaration.name));

/** @hime5 hime5.concept-tags.one-line How a concept is written above the constant that holds its value. */
const ONE_LINE = `/** @${OWNER_TAG} <concept-id> <description> */`;

const spansLines = (declaration: VariableDeclaration): boolean =>
  pipe(
    getJSDocTags(declaration),
    Arr.filter((tag) => tag.tagName.text === OWNER_TAG),
    Arr.some((tag) => Str.includes("\n")(tag.parent.getText())),
  );

const tagProblemOf = (declaration: VariableDeclaration): Option.Option<string> => {
  const name = declaration.name.getText();
  const annotations = annotationsOf(declaration);
  if (Arr.isReadonlyArrayEmpty(annotations)) {
    return Option.some(
      `${name} holds a value, so it names a concept. Write ${ONE_LINE} on the line above it.`,
    );
  }
  if (
    pipe(
      annotations,
      Arr.some(({ description }) => Str.isEmpty(description)),
    )
  ) {
    return Option.some(
      `The concept tag of ${name} has no description. Write ${ONE_LINE} with what the value means after the id.`,
    );
  }
  if (spansLines(declaration)) {
    return Option.some(
      `The concept tag of ${name} spans several lines. Write it as ${ONE_LINE} on one line with nothing else in the comment.`,
    );
  }
  return Option.none();
};

export const untaggedConstantsIn =
  (checker: Checker) =>
  (sourceFile: SourceFile): readonly Problem[] =>
    pipe(
      sourceFile.statements,
      Arr.fromIterable,
      Arr.filter((statement) => isVariableStatement(statement)),
      Arr.flatMap((statement) => Arr.fromIterable(statement.declarationList.declarations)),
      Arr.filter((declaration) => isModuleConst(declaration)),
      Arr.filter((declaration) => holdsValue(checker)(declaration)),
      Arr.map((declaration) =>
        Option.map(tagProblemOf(declaration), (message) =>
          problemAt({ rule: CONCEPT_TAG_RULE, message })(declaration),
        ),
      ),
      Arr.getSomes,
    );
