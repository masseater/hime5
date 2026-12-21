import { dependencyEntries } from "@r_masseater/repo-kit/package-dependencies";
import { mentions, packageDirectoryOf, withProject } from "@r_masseater/repo-kit/project";
import type { Project, Workspace } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { OWNER_TAG } from "./concept-tags.ts";
import { distinctProjectScanIn } from "./distinct-candidates.ts";
import { literalConstantsIn } from "./literal-constants.ts";
import { combineOwnerScans, mergeScans, NOTHING_SCANNED, ownerScansIn } from "./owners.ts";
import type { OwnerScan } from "./owners.ts";
import { isExternalDeclarationPath, upstreamOwnersIn } from "./upstream-owners.ts";

/** @hime5 hime5.owner-scan.read-concurrency */
const READ_CONCURRENCY = 16;

const hasTaggedDependency =
  (workspace: Workspace, tag: string) =>
  (configPath: string): Effect.Effect<boolean, never, RepositoryFiles> =>
    Effect.gen(function* checkDependencies() {
      const files = yield* RepositoryFiles;
      const directory = yield* packageDirectoryOf(workspace.root)(files.dirname(configPath));
      const entries = yield* dependencyEntries(directory);
      const texts = yield* Effect.forEach(
        entries,
        (entry) => files.readFile(entry.declarationsPath),
        { concurrency: 1 },
      );
      const includesTag = Str.includes(tag);
      return pipe(
        texts,
        Arr.some((text) => Option.exists(text, includesTag)),
      );
    });

const externalTagChecker = (
  tag: string,
): ((fileName: string) => Effect.Effect<boolean, never, RepositoryFiles>) => {
  const cache = new Map<string, boolean>();
  const includesTag = Str.includes(tag);
  return (fileName: string): Effect.Effect<boolean, never, RepositoryFiles> =>
    Option.match(Option.fromUndefinedOr(cache.get(fileName)), {
      onSome: Effect.succeed,
      onNone: () =>
        Effect.gen(function* readCandidate() {
          const files = yield* RepositoryFiles;
          const content = yield* files.readFile(fileName);
          const found = Option.exists(content, includesTag);
          cache.set(fileName, found);
          return found;
        }),
    });
};

const taggedExternalFilesIn = (
  fileNames: readonly string[],
  checkFile: (fileName: string) => Effect.Effect<boolean, never, RepositoryFiles>,
): Effect.Effect<ReadonlySet<string>, never, RepositoryFiles> =>
  Effect.gen(function* scanExternalFiles() {
    const candidates = pipe(fileNames, Arr.filter(isExternalDeclarationPath));
    const entries = yield* Effect.forEach(
      candidates,
      (fileName) => checkFile(fileName).pipe(Effect.map((found) => [fileName, found] as const)),
      { concurrency: READ_CONCURRENCY },
    );
    return new Set(
      pipe(
        entries,
        Arr.filter(([, found]) => found),
        Arr.map(([fileName]) => fileName),
      ),
    );
  });

const ownerConfigCheckOf = (
  workspace: Workspace,
  tag: string,
): ((configPath: string) => Effect.Effect<boolean, never, RepositoryFiles>) => {
  const localMentions = mentions(tag)(workspace.compiler);
  const depMentions = hasTaggedDependency(workspace, tag);
  return (configPath) =>
    Effect.gen(function* checkConfig() {
      if (yield* localMentions(configPath)) {
        return true;
      }
      return yield* depMentions(configPath);
    });
};

const ownersIn = (project: Project, taggedFiles: ReadonlySet<string>): OwnerScan => {
  const upstream = upstreamOwnersIn(project, taggedFiles);
  const local = pipe(project.sourceFiles, Arr.flatMap(ownerScansIn(project)));
  const constants = pipe(project.sourceFiles, Arr.flatMap(literalConstantsIn(project)));
  return mergeScans([
    {
      ...NOTHING_SCANNED,
      concepts: upstream.concepts,
      owners: upstream.owners,
      constants: upstream.constants,
    },
    ...local,
    { ...NOTHING_SCANNED, constants },
    { ...NOTHING_SCANNED, ...distinctProjectScanIn(project) },
  ]);
};

const projectScannerOf = (
  tag: string,
): ((project: Project) => Effect.Effect<OwnerScan, never, RepositoryFiles>) => {
  const checkExternal = externalTagChecker(tag);
  return (project) =>
    Effect.gen(function* scanProjectOwners() {
      const tagged = yield* taggedExternalFilesIn(project.programFiles, checkExternal);
      return ownersIn(project, tagged);
    });
};

/** @hime5 hime5.owner-scan.owner-scanner */
export type OwnerScanner = (
  configPath: string,
  project: Project,
) => Effect.Effect<OwnerScan, never, RepositoryFiles>;

export const ownerScannerOf = (workspace: Workspace): OwnerScanner => {
  const tag = `@${OWNER_TAG}`;
  const isOwnerConfig = ownerConfigCheckOf(workspace, tag);
  const scanProject = projectScannerOf(tag);
  return (configPath, project) =>
    Effect.gen(function* scanConfigOwners() {
      if (!(yield* isOwnerConfig(configPath))) {
        return NOTHING_SCANNED;
      }
      return yield* scanProject(project);
    }).pipe(Effect.withSpan("scanProjectOwners"));
};

export const scanOwners = Effect.fn(function* scanOwners(
  workspace: Workspace,
  configPaths: readonly string[],
) {
  const tag = `@${OWNER_TAG}`;
  const ownerConfigs = yield* pipe(configPaths, Effect.filter(ownerConfigCheckOf(workspace, tag)));
  const scans = yield* Effect.forEach(
    ownerConfigs,
    (configPath) => withProject(workspace)(configPath)(projectScannerOf(tag)),
    { concurrency: 1 },
  );
  return combineOwnerScans(Arr.getSomes(scans));
});
