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
import type { Value } from "@r_masseater/repo-kit/values";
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
import type { ValueEntry } from "./const-values.ts";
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

/** @hime5 hime5.upstream-owners.upstream-owner */
export interface UpstreamOwner extends UpstreamConcept {
  readonly values: readonly Value[];
}

/** @hime5 hime5.upstream-owners.upstream-scan */
export interface UpstreamScan {
  readonly concepts: readonly UpstreamConcept[];
  readonly owners: readonly UpstreamOwner[];
  readonly constants: readonly UpstreamConstant[];
}

/** @hime5 hime5.upstream-owners.upstream-constant */
export interface UpstreamConstant extends UpstreamConcept {
  readonly values: readonly Value[];
  readonly exported: boolean;
  readonly entries: readonly ValueEntry[];
}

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
        Option.map((found): UpstreamConstant => ({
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

const upstreamScanOf =
  (project: Project) =>
  (sourceFile: SourceFile): UpstreamScan => {
    const results = pipe(
      annotatedIn(sourceFile),
      Arr.map((annotated) => upstreamOwnerOf(project)(annotated)),
    );
    return {
      concepts: pipe(
        results,
        Arr.flatMap((result) => result.concepts),
      ),
      owners: pipe(
        results,
        Arr.flatMap((result) => result.owners),
      ),
      constants: pipe(
        results,
        Arr.flatMap((result) => result.constants),
      ),
    };
  };

export const upstreamOwnersIn = (
  project: Project,
  taggedFiles?: ReadonlySet<string>,
): UpstreamScan => {
  const scans = pipe(externalTaggedFilesOf(project, taggedFiles), Arr.map(upstreamScanOf(project)));
  return {
    concepts: pipe(
      scans,
      Arr.flatMap((scan) => scan.concepts),
    ),
    owners: pipe(
      scans,
      Arr.flatMap((scan) => scan.owners),
    ),
    constants: pipe(
      scans,
      Arr.flatMap((scan) => scan.constants),
    ),
  };
};

export const upstreamOwnersOfFile =
  (project: Project) =>
  (sourceFile: SourceFile): readonly UpstreamOwner[] => {
    if (
      !isExternalDeclarationPath(sourceFile.fileName) ||
      !isTaggedExternalFile(project)(sourceFile)
    ) {
      return [];
    }
    return upstreamScanOf(project)(sourceFile).owners;
  };
