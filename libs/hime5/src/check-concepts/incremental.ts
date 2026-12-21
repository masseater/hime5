import { implementationFingerprint, listConfigFiles } from "@r_masseater/repo-kit/project";
import { cachedResults } from "@r_masseater/repo-kit/results";
import type { ResultStore } from "@r_masseater/repo-kit/results";
import { Effect, Fiber } from "effect";

import { TOOL_NAME } from "#/tool-name.ts";

import { projectFactsJson } from "./facts.ts";
import type { ProjectFacts } from "./facts.ts";
import { currentCommand, idleCores, runWorkers, workersFor } from "./parallel.ts";
import type { SelfCommand } from "./parallel.ts";
import { readOutputs, recordProjectFacts } from "./record.ts";

/** @hime5 hime5.incremental.one */
const ONE = 1;

/** @hime5 hime5.incremental.facts-run */
interface FactsRun {
  readonly root: string;
  readonly self: SelfCommand;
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

/** @internal */
export const computedInProcess = Effect.fn(function* computedInProcess(
  root: string,
  missing: readonly string[],
) {
  yield* recordProjectFacts({ root, configs: missing, sourceChecks: [] });
  return yield* readOutputs(root, missing);
});

const computedFacts = Effect.fn(function* computedFacts(
  { root, self, idle }: FactsRun,
  missing: readonly string[],
) {
  const workers = yield* workersForMissing(missing, idle);
  if (workers === ONE) {
    return yield* computedInProcess(root, missing);
  }
  yield* runWorkers({ root, configs: missing, self, workers });
  return yield* readOutputs(root, missing);
});

/** @internal */
export const factsStoreOf = Effect.fn(function* factsStoreOf(root: string) {
  const codec = yield* projectFactsJson(root);
  const implementation = yield* implementationFingerprint(import.meta.filename);
  const store: ResultStore<ProjectFacts> = {
    root,
    tool: TOOL_NAME,
    salt: [implementation],
    codec,
  };
  return store;
});

/** @internal */
export const projectFactsInParallel = Effect.fn(function* projectFactsInParallel(root: string) {
  const sampling = yield* Effect.forkChild(idleCores());
  const configs = yield* listConfigFiles(root);
  const store = yield* factsStoreOf(root);
  const run = { root, self: currentCommand(), idle: Fiber.join(sampling) };
  return yield* cachedResults(store)(configs, (missing) => computedFacts(run, missing));
});
