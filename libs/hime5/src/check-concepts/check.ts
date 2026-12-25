import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option } from "effect";

import { listConfigFiles, withIndexedProject, withRecordedProject } from "#/repo-kit/index.ts";
import type { IndexedProject, Recorded, SourceCheck, Workspace } from "#/repo-kit/index.ts";

import { projectFactsOf } from "./analysis.ts";
import { openConceptWorkspace } from "./concept-tags.ts";
import { NO_FACTS } from "./facts.ts";
import type { ProjectFacts } from "./facts.ts";
import { ownerScannerOf } from "./owner-scan.ts";
import { prefetchProject } from "./prefetch.ts";
import { repositoryProblemsAt } from "./repository-problems.ts";
import { tagChangesOf } from "./tag-changes.ts";

const collectedFacts = (
  workspace: Workspace,
  sourceChecks: readonly SourceCheck[],
): ((
  configPath: string,
  project: IndexedProject,
) => Effect.Effect<ProjectFacts, never, RepositoryFiles>) => {
  const scanOwners = ownerScannerOf(workspace);
  return (configPath, project) =>
    Effect.gen(function* collectFacts() {
      yield* Effect.sync(() => {
        prefetchProject(project);
      }).pipe(Effect.withSpan("prefetchProject"));
      const ownerScan = yield* scanOwners(configPath, project);
      const judged = yield* Effect.sync(() =>
        projectFactsOf({ ownerScan, sourceChecks })(project),
      ).pipe(Effect.withSpan("analyzeProject"));
      const tagChanges = yield* tagChangesOf(
        { root: workspace.root, configPath, project },
        judged.problems,
      );
      return { ...judged, tagChanges };
    });
};

export const projectFactsAt = (
  workspace: Workspace,
  sourceChecks: readonly SourceCheck[],
): ((configPath: string) => Effect.Effect<ProjectFacts, never, RepositoryFiles>) => {
  const collect = collectedFacts(workspace, sourceChecks);
  return (configPath) =>
    withIndexedProject(workspace)(configPath)((project) => collect(configPath, project)).pipe(
      Effect.map(Option.getOrElse(() => NO_FACTS)),
      Effect.withSpan("projectFacts", { attributes: { "hime5.config": configPath } }),
    );
};

export const recordedFactsAt = (
  workspace: Workspace,
  sourceChecks: readonly SourceCheck[],
): ((configPath: string) => Effect.Effect<Recorded<ProjectFacts>, never, RepositoryFiles>) => {
  const collect = collectedFacts(workspace, sourceChecks);
  return (configPath) =>
    withRecordedProject(workspace)(configPath)((project) => collect(configPath, project)).pipe(
      Effect.map(({ value, inputs }) => ({
        value: Option.getOrElse(value, () => NO_FACTS),
        inputs,
      })),
      Effect.withSpan("projectFacts", { attributes: { "hime5.config": configPath } }),
    );
};

export const checkRepository = Effect.fn(function* checkRepository(
  root: string,
  sourceChecks: readonly SourceCheck[] = [],
) {
  const workspace = yield* openConceptWorkspace(root);
  const configPaths = yield* listConfigFiles(root);
  const facts = yield* Effect.forEach(configPaths, projectFactsAt(workspace, sourceChecks), {
    concurrency: 1,
  });
  return yield* repositoryProblemsAt(root, facts);
}, Effect.scoped);
