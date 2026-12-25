import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Fiber } from "effect";

import { cachedResults, implementationFingerprint, listConfigFiles } from "#/repo-kit/index.ts";
import { toolName } from "#/tool-name.ts";

import { projectFactsJson } from "./facts.ts";
import type { ProjectFacts } from "./facts.ts";
import { idleCores, workersFor } from "./parallel.ts";
import { computedInProcess } from "./record.ts";
import { computedInWorkers } from "./workers.ts";

/** @hime5 hime5.incremental.one */
const ONE = 1;

/** @hime5 hime5.incremental.facts-run */
interface FactsRun {
  readonly root: string;
  readonly idle: Effect.Effect<number>;
}

const workersForMissing = (
  missing: readonly string[],
  idle: Effect.Effect<number>,
): Effect.Effect<number> => {
  if (missing.length <= ONE) {
    return Effect.succeed(ONE);
  }
  return idle.pipe(Effect.map((cores) => workersFor(missing.length, cores)));
};

const computedFacts = Effect.fn(function* computedFacts(
  { root, idle }: FactsRun,
  missing: readonly string[],
) {
  const workers = yield* workersForMissing(missing, idle);
  if (workers === ONE) {
    return yield* computedInProcess(root, missing);
  }
  return yield* computedInWorkers({ root, configs: missing, workers });
});

/** @internal */
export const factsStoreOf = Effect.fn(function* factsStoreOf(root: string) {
  const files = yield* RepositoryFiles;
  const codec = yield* projectFactsJson(root);
  const implementation = yield* implementationFingerprint(import.meta.filename);
  const store: Parameters<typeof cachedResults<ProjectFacts>>[0] = {
    root,
    tool: toolName(),
    salt: [implementation, files.basename(root)],
    codec,
  };
  return store;
});

/** @internal */
export const projectFactsInParallel = Effect.fn(function* projectFactsInParallel(root: string) {
  const sampling = yield* Effect.forkChild(idleCores());
  const configs = yield* listConfigFiles(root);
  const store = yield* factsStoreOf(root);
  const run = { root, idle: Fiber.join(sampling) };
  return yield* cachedResults(store)(configs, (missing) => computedFacts(run, missing));
});
