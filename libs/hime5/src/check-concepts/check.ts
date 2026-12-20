import { listConfigFiles, openWorkspace, withProject } from "@r_masseater/repo-kit/project";
import type { SourceCheck, Workspace } from "@r_masseater/repo-kit/project";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option } from "effect";

import { projectFactsOf } from "./analysis.ts";
import { NO_FACTS } from "./facts.ts";
import type { ProjectFacts } from "./facts.ts";
import { ownerScannerOf } from "./owner-scan.ts";
import { prefetchProject } from "./prefetch.ts";
import { repositoryProblemsAt } from "./repository-problems.ts";

export const projectFactsAt = (
  workspace: Workspace,
  sourceChecks: readonly SourceCheck[],
): ((configPath: string) => Effect.Effect<ProjectFacts, never, RepositoryFiles>) => {
  const scanOwners = ownerScannerOf(workspace);
  return (configPath) =>
    withProject(workspace)(configPath)((project) =>
      Effect.gen(function* collectFacts() {
        yield* Effect.sync(() => {
          prefetchProject(project);
        }).pipe(Effect.withSpan("prefetchProject"));
        const ownerScan = yield* scanOwners(configPath, project);
        return yield* Effect.sync(() => projectFactsOf({ ownerScan, sourceChecks })(project)).pipe(
          Effect.withSpan("analyzeProject"),
        );
      }),
    ).pipe(
      Effect.map(Option.getOrElse(() => NO_FACTS)),
      Effect.withSpan("projectFacts", { attributes: { "hime5.config": configPath } }),
    );
};

export const repositoryFactsOf = Effect.fn(function* repositoryFactsOf(
  root: string,
  sourceChecks: readonly SourceCheck[] = [],
) {
  const workspace = yield* openWorkspace(root);
  const configPaths = yield* listConfigFiles(root);
  return yield* Effect.forEach(configPaths, projectFactsAt(workspace, sourceChecks), {
    concurrency: 1,
  });
}, Effect.scoped);

export const checkRepository = Effect.fn(function* checkRepository(
  root: string,
  sourceChecks: readonly SourceCheck[] = [],
) {
  const facts = yield* repositoryFactsOf(root, sourceChecks);
  return yield* repositoryProblemsAt(root, facts);
});
