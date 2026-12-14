import { sortProblems } from "@r_masseater/repo-kit/problem";
import {
  listConfigFiles,
  projectInputs,
  typeScriptCompiler,
  withProject,
} from "@r_masseater/repo-kit/project";
import type { Project, SourceCheck, Workspace } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema, Array as Arr, pipe } from "effect";

import { analyzeProject } from "./analysis.ts";
import type { ProjectChecks } from "./analysis.ts";
import { analysisCache, keyOf, withAnalyses } from "./cache.ts";
import type { Analyses, Analysis, AnalysisCache } from "./cache.ts";
import { unownedSiteOf } from "./duplicates.ts";
import type { PackageScope } from "./duplicates.ts";
import { scanOwners } from "./owner-scan.ts";
import type { Owner, OwnerScan } from "./owners.ts";
import { repositoryProblemsAt } from "./repository-problems.ts";

const scopeOf = (project: Project, configPath: string): PackageScope => ({
  name: Option.getOrElse(project.packageName, () => configPath),
  dependencies: project.workspaceDependencies,
});

/** @hime5 hime5.check.context */
interface Context {
  readonly workspace: Workspace;
  readonly owners: readonly Owner[];
  readonly sourceChecks: readonly SourceCheck[];
  readonly cache: AnalysisCache;
  readonly analyses: Analyses;
  readonly listed: readonly string[];
}

const freshAnalysis =
  ({ workspace, owners, sourceChecks }: Context) =>
  (configPath: string): Effect.Effect<Option.Option<Analysis>, never, RepositoryFiles> =>
    withProject(workspace)(configPath)((project) =>
      Effect.sync(() => {
        const analysis = analyzeProject({ owners, sourceChecks })(project);
        const scope = scopeOf(project, configPath);
        return {
          problems: analysis.problems,
          unowned: pipe(analysis.unowned, Arr.map(unownedSiteOf(scope))),
          literals: pipe(
            analysis.literals,
            Arr.map((entry) => ({ ...entry, scope })),
          ),
        };
      }).pipe(Effect.withSpan("analyzeProject")),
    );

const keyedAnalysis =
  (context: Context) =>
  (
    configPath: string,
    key: string,
  ): Effect.Effect<Option.Option<Analysis>, never, RepositoryFiles> =>
    Effect.gen(function* lookupAnalysis() {
      const cached = yield* context.analyses.read(key);
      if (Option.isSome(cached)) {
        return cached;
      }
      const fresh = yield* freshAnalysis(context)(configPath);
      yield* Option.match(fresh, {
        onNone: () => Effect.void,
        onSome: (analysis) => context.analyses.write(key, analysis),
      });
      return fresh;
    });

const analyzeConfig =
  (context: Context) =>
  (
    configPath: string,
  ): Effect.Effect<Option.Option<readonly [string, Analysis]>, never, RepositoryFiles> =>
    Effect.gen(function* analyzeOne() {
      const inputs = yield* projectInputs(context)(configPath);
      if (Option.isNone(inputs)) {
        return Option.none();
      }
      const key = yield* keyOf(context.cache)(configPath, inputs.value);
      const analysis = yield* keyedAnalysis(context)(configPath, key);
      return pipe(
        analysis,
        Option.map((found) => [key, found] as const),
      );
    });

const encodeOwners = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const cacheFor = Effect.fn("cacheFor")(function* cacheFor(root: string, owners: readonly Owner[]) {
  const plain = pipe(
    owners,
    Arr.map((owner) => ({ ...owner, packageName: Option.getOrNull(owner.packageName) })),
  );
  const encoded = yield* encodeOwners(plain).pipe(Effect.orElseSucceed(() => ""));
  return yield* analysisCache(root, encoded);
});

const analyzeProjects = Effect.fn("analyzeProjects")(function* analyzeProjects(
  workspace: Workspace,
  { owners, sourceChecks }: ProjectChecks,
  configPaths: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const cache = yield* cacheFor(workspace.root, owners);
  const listed = yield* files.listedFiles(workspace.root);
  const found = yield* withAnalyses(cache)((analyses) =>
    Effect.gen(function* analyzeCached() {
      const keyed = yield* Effect.forEach(
        configPaths,
        analyzeConfig({ workspace, owners, sourceChecks, cache, analyses, listed }),
        { concurrency: 1 },
      );
      const analyzed = Arr.getSomes(keyed);
      yield* analyses.prune(
        pipe(
          analyzed,
          Arr.map(([key]) => key),
        ),
      );
      return analyzed;
    }),
  );
  return pipe(
    found,
    Arr.map(([, analysis]) => analysis),
  );
});

export const checkRepository = Effect.fn("checkRepository")(function* checkRepository(
  root: string,
  sourceChecks: readonly SourceCheck[] = [],
) {
  const files = yield* RepositoryFiles;
  const compiler = yield* typeScriptCompiler;
  const generated = yield* files.generatedFiles(root);
  const workspace: Workspace = { compiler, root, generated };
  const configPaths = yield* listConfigFiles(root);
  const ownerScan: OwnerScan = yield* scanOwners(workspace, configPaths);
  const analyses = yield* analyzeProjects(
    workspace,
    { owners: ownerScan.owners, sourceChecks },
    configPaths,
  );
  const found = yield* repositoryProblemsAt(root, analyses);
  return sortProblems([...ownerScan.problems, ...found]);
}, Effect.scoped);
