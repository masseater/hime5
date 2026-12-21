import { isIdentifier, SyntaxKind } from "@r_masseater/repo-kit/compiler";
import type {
  InterfaceDeclaration,
  Node,
  SourceFile,
  TypeAliasDeclaration,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import type { Project } from "@r_masseater/repo-kit/project";
import {
  columnOf,
  descendantsOf,
  isExternalDeclaration,
  lineOf,
  packageOf,
} from "@r_masseater/repo-kit/syntax";
import { finiteOrObjectValuesOf } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { DECLARATION_SUFFIXES } from "#/declaration-files.ts";

import {
  annotationsOf,
  holdsValue,
  isDeclarationModuleConst,
  isModuleType,
  OWNER_TAG,
} from "./concept-tags.ts";
import type { Annotated } from "./concept-tags.ts";
import { declarationLiteralEntriesOf, literalConstValuesOf } from "./const-values.ts";
import { mergeScans, NOTHING_SCANNED } from "./owners.ts";
import type { LiteralConstant, Owner, OwnerScan } from "./owners.ts";
import { isDerivedType } from "./type-derivation.ts";
import type { ModuleType } from "./type-derivation.ts";

/** @hime5 hime5.upstream-owners.upstream-concept */
export interface UpstreamConcept {
  readonly conceptId: string;
  readonly key: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly packageName: Option.Option<string>;
  readonly upstream: true;
}

export type UpstreamScan = Pick<OwnerScan, "concepts" | "owners" | "constants">;

/** @hime5 hime5.upstream-owners.declaration-kinds */
const DECLARATION_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.VariableDeclaration,
  SyntaxKind.InterfaceDeclaration,
  SyntaxKind.TypeAliasDeclaration,
]);

/** @hime5 hime5.upstream-owners.empty */
const EMPTY: UpstreamScan = { concepts: [], owners: [], constants: [] };

const upstreamConceptOf = (
  node: VariableDeclaration | InterfaceDeclaration | TypeAliasDeclaration,
  conceptId: string,
  key: string,
): UpstreamConcept => ({
  conceptId,
  key,
  name: node.name.getText(),
  file: node.getSourceFile().fileName,
  line: lineOf(node),
  column: columnOf(node),
  packageName: Option.some(packageOf(node.getSourceFile().fileName)),
  upstream: true,
});

const upstreamTypeOf =
  (project: Project) =>
  (node: ModuleType, conceptId: string): UpstreamScan => {
    if (isDerivedType(project.checker, project.program)(node)) {
      return EMPTY;
    }
    const key = `${node.getSourceFile().fileName}#${node.name.text}`;
    return { concepts: [upstreamConceptOf(node, conceptId, key)], owners: [], constants: [] };
  };

const upstreamConstOf =
  (project: Project) =>
  (node: VariableDeclaration, conceptId: string): UpstreamScan => {
    if (!isIdentifier(node.name)) {
      return EMPTY;
    }
    const key = `${node.getSourceFile().fileName}#${node.name.text}`;
    const concept = upstreamConceptOf(node, conceptId, key);
    const values = finiteOrObjectValuesOf(project.checker)(
      project.checker.getTypeAtLocation(node.name),
    );
    return {
      concepts: [concept],
      owners: Option.match(values, {
        onNone: () => [],
        onSome: (found) => [{ ...concept, values: found }],
      }),
      constants: pipe(
        literalConstValuesOf(project.checker)(node),
        Option.map((found): LiteralConstant => ({
          ...concept,
          values: found,
          exported: true,
          entries: declarationLiteralEntriesOf(project.checker)(node),
        })),
        Option.toArray,
      ),
    };
  };

const upstreamOwnerOf =
  (project: Project) =>
  (annotated: Annotated): UpstreamScan => {
    const { node, conceptId } = annotated;
    if (conceptId === "") {
      return EMPTY;
    }
    if (isModuleType(node)) {
      return upstreamTypeOf(project)(node, conceptId);
    }
    if (!isDeclarationModuleConst(node) || !holdsValue(project.checker)(node)) {
      return EMPTY;
    }
    return upstreamConstOf(project)(node, conceptId);
  };

const annotatedIn = (sourceFile: SourceFile): readonly Annotated[] =>
  pipe(
    descendantsOf(sourceFile),
    Arr.filter((node: Node) => DECLARATION_KINDS.has(node.kind)),
    Arr.flatMap((node) => annotationsOf(node)),
  );

/** @hime5 hime5.upstream-owners.node-modules-segment */
const NODE_MODULES_SEGMENT = "/node_modules/";

export const isExternalDeclarationPath = (fileName: string): boolean =>
  Str.includes(NODE_MODULES_SEGMENT)(fileName) &&
  pipe(
    DECLARATION_SUFFIXES,
    Arr.some((suffix) => Str.endsWith(suffix)(fileName)),
  );

const candidatePathsOf = (
  project: Project,
  taggedFiles?: ReadonlySet<string>,
): readonly string[] => {
  const predicate = Option.match(Option.fromUndefinedOr(taggedFiles), {
    onNone: () => isExternalDeclarationPath,
    onSome:
      (tagged) =>
      (fileName: string): boolean =>
        tagged.has(fileName),
  });
  return pipe(project.programFiles, Arr.filter(predicate));
};

const isTaggedExternalFile =
  (project: Project) =>
  (sourceFile: SourceFile): boolean =>
    sourceFile.isDeclarationFile &&
    isExternalDeclaration(project.program)(sourceFile) &&
    Str.includes(`@${OWNER_TAG}`)(sourceFile.text);

const externalTaggedFilesOf = (
  project: Project,
  taggedFiles?: ReadonlySet<string>,
): readonly SourceFile[] =>
  pipe(
    candidatePathsOf(project, taggedFiles),
    Arr.flatMap((fileName) =>
      Option.toArray(Option.fromUndefinedOr(project.program.getSourceFile(fileName))),
    ),
    Arr.filter(isTaggedExternalFile(project)),
  );

const mergedUpstream = (scans: readonly UpstreamScan[]): UpstreamScan => {
  const merged = mergeScans(
    pipe(
      scans,
      Arr.map((scan) => ({ ...NOTHING_SCANNED, ...scan })),
    ),
  );
  return { concepts: merged.concepts, owners: merged.owners, constants: merged.constants };
};

const upstreamScanOf =
  (project: Project) =>
  (sourceFile: SourceFile): UpstreamScan =>
    mergedUpstream(
      pipe(
        annotatedIn(sourceFile),
        Arr.map((annotated) => upstreamOwnerOf(project)(annotated)),
      ),
    );

export const upstreamOwnersIn = (
  project: Project,
  taggedFiles?: ReadonlySet<string>,
): UpstreamScan => {
  const scans = pipe(externalTaggedFilesOf(project, taggedFiles), Arr.map(upstreamScanOf(project)));
  return mergedUpstream(scans);
};

export const upstreamOwnersOfFile =
  (project: Project) =>
  (sourceFile: SourceFile): readonly Owner[] => {
    if (
      !isExternalDeclarationPath(sourceFile.fileName) ||
      !isTaggedExternalFile(project)(sourceFile)
    ) {
      return [];
    }
    return upstreamScanOf(project)(sourceFile).owners;
  };
