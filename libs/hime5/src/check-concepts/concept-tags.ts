import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Effect, Scope } from "effect";

import {
  SyntaxKind,
  getJSDocTags,
  getTextOfJSDocComment,
  isIdentifier,
  isInterfaceDeclaration,
  isSourceFile,
  isTypeAliasDeclaration,
  isVariableDeclaration,
  isVariableDeclarationList,
  isVariableStatement,
} from "#/compiler.ts";
import type { Node, SourceFile, VariableDeclaration, VariableDeclarationList } from "#/compiler.ts";
import { openWorkspace } from "#/repo-kit/index.ts";
import type { Workspace } from "#/repo-kit/index.ts";
import { conceptTag } from "#/tool-name.ts";

import type { ModuleType } from "./type-derivation.ts";

/** @hime5 hime5.concept-tags.annotated */
export interface Annotated {
  readonly node: Node;
  readonly conceptId: string;
  readonly description: string;
}

/** @hime5 hime5.concept-tags.owner-tag */
export const OWNER_TAG = conceptTag();

/** @hime5 hime5.concept-tags.owner-marker */
export const OWNER_MARKER = `@${OWNER_TAG}`;

export const openConceptWorkspace = (
  root: string,
): Effect.Effect<Workspace, never, RepositoryFiles | Scope.Scope> =>
  openWorkspace(root, OWNER_MARKER);

/** @hime5 hime5.concept-tags.start-index */
const START_INDEX = 0;

const isWhitespace = (character: string): boolean =>
  character === " " ||
  character === "\t" ||
  character === "\n" ||
  character === "\r" ||
  character === "\f" ||
  character === "\v";

const splitConceptText = (text: string): readonly [conceptId: string, description: string] => {
  const trimmed = Str.trim(text);
  if (Str.isEmpty(trimmed)) {
    return ["", ""];
  }
  const gap = pipe(
    Arr.makeBy(trimmed.length, (index) => index),
    Arr.findFirst((index) => Option.exists(Str.charAt(index)(trimmed), isWhitespace)),
  );
  return Option.match(gap, {
    onNone: () => [trimmed, ""] as const,
    onSome: (index) =>
      [Str.slice(START_INDEX, index)(trimmed), Str.trim(Str.slice(index)(trimmed))] as const,
  });
};

const annotationOf = (node: Node, text: string): Annotated => {
  const [conceptId, description] = splitConceptText(text);
  return { node, conceptId, description };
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

const hasTypeParameters = (node: ModuleType): boolean =>
  Arr.isReadonlyArrayNonEmpty(Arr.fromIterable(node.typeParameters ?? []));

export const isModuleType = (node: Node): node is ModuleType =>
  (isInterfaceDeclaration(node) || isTypeAliasDeclaration(node)) &&
  isSourceFile(node.parent) &&
  !hasTypeParameters(node);

/** @hime5 hime5.concept-tags.concept-target-node */
export type ConceptTargetNode = VariableDeclaration | ModuleType;

export const moduleDeclarationsIn = (sourceFile: SourceFile): readonly ConceptTargetNode[] =>
  pipe(
    sourceFile.statements,
    Arr.fromIterable,
    Arr.flatMap((statement): readonly ConceptTargetNode[] => {
      if (isVariableStatement(statement)) {
        return pipe(
          statement.declarationList.declarations,
          Arr.fromIterable,
          Arr.filter(isModuleConst),
        );
      }
      if (isModuleType(statement)) {
        return [statement];
      }
      return [];
    }),
  );
