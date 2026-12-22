import type {
  declarationKey,
  withIndexedProject,
  withProject,
} from "@r_masseater/repo-kit/project";

import type { Checker, SourceFile } from "#/compiler.ts";

import type { Problem } from "./problem.ts";

export {
  declarationKey,
  describeLibraryType,
  implementationFingerprint,
  isObjectType,
  listConfigFiles,
  locationOf,
  mentions,
  openWorkspace,
  packageDirectoryOf,
  prefetchOf,
  valueProbesAhead,
  withIndexedProject,
  withProject,
} from "@r_masseater/repo-kit/project";

type LibraryIndex = IndexedProject["library"];

export type Workspace = Parameters<typeof withProject>[0];

export type Project = Parameters<Parameters<ReturnType<ReturnType<typeof withProject>>>[0]>[0];

export type IndexedProject = Parameters<
  Parameters<ReturnType<ReturnType<typeof withIndexedProject>>>[0]
>[0];

export type LibraryVocabulary = LibraryIndex["vocabularies"][number];

export type LibraryShape = LibraryIndex["shapes"][number];

export type DeclarationLocation = Parameters<typeof declarationKey>[0];

/** @hime5 hime5.repo-kit.source-check */
export type SourceCheck = (checker: Checker) => (sourceFile: SourceFile) => readonly Problem[];
