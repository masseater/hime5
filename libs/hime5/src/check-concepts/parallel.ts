import { availableParallelism } from "node:os";
import { argv, availableMemory, cpuUsage, execArgv, execPath } from "node:process";

import { mustSucceed } from "@r_masseater/node-repo/process";
import { idleCoresBetween, sampleCpu } from "@r_masseater/repo-kit/load";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Duration, Effect, Option, Order, Record as Rec, pipe } from "effect";

import { readOutputs } from "./record.ts";
import { repositoryProblemsAt } from "./repository-problems.ts";

/** @hime5 hime5.parallel.none */
const NONE = 0;

/** @hime5 hime5.parallel.one */
const ONE = 1;

/** @hime5 hime5.parallel.script-index */
const SCRIPT_INDEX = 1;

/** @hime5 hime5.parallel.sample-seconds */
const SAMPLE_SECONDS = 1;

/** @hime5 hime5.parallel.microseconds-per-second */
const MICROSECONDS_PER_SECOND = 1_000_000;

/** @hime5 hime5.parallel.sample-interval */
const SAMPLE_INTERVAL = Duration.seconds(SAMPLE_SECONDS);

/** @hime5 hime5.parallel.worker-bytes */
const WORKER_BYTES = 2_147_483_648;

/** @hime5 hime5.parallel.source-pathspecs */
const SOURCE_PATHSPECS = ["*.ts", "*.tsx", "*.mts", "*.cts"] as const;

/** @hime5 hime5.parallel.facts-command */
export const FACTS_COMMAND = "project-facts";

/** @hime5 hime5.parallel.self-command */
export interface SelfCommand {
  readonly command: string;
  readonly args: readonly string[];
}

/** @hime5 hime5.parallel.weighted */
export interface Weighted {
  readonly config: string;
  readonly weight: number;
}

/** @hime5 hime5.parallel.bucket */
interface Bucket {
  readonly configs: readonly string[];
  readonly load: number;
}

/** @internal */
export const currentCommand = (): SelfCommand => ({
  command: execPath,
  args: [...execArgv, ...Option.toArray(Option.fromUndefinedOr(argv[SCRIPT_INDEX]))],
});

const byLoad = Order.mapInput(Order.Number, (bucket: Bucket) => bucket.load);

const byHeaviestFirst = Order.combine(
  Order.mapInput(Order.flip(Order.Number), (entry: Weighted) => entry.weight),
  Order.mapInput(Order.String, (entry: Weighted) => entry.config),
);

const lightest = (buckets: readonly Bucket[]): number =>
  pipe(
    buckets,
    Arr.map((bucket, index) => ({ bucket, index })),
    Arr.sortBy(Order.mapInput(byLoad, (entry) => entry.bucket)),
    Arr.head,
    Option.match({ onNone: () => NONE, onSome: (entry) => entry.index }),
  );

const withEntry = (buckets: readonly Bucket[], entry: Weighted): readonly Bucket[] => {
  const index = lightest(buckets);
  return pipe(
    buckets,
    Arr.map((bucket, at): Bucket => {
      if (at !== index) {
        return bucket;
      }
      return { configs: [...bucket.configs, entry.config], load: bucket.load + entry.weight };
    }),
  );
};

/** @internal */
export const partitionedBy = (
  weighted: readonly Weighted[],
  workers: number,
): readonly (readonly string[])[] => {
  const empty: readonly Bucket[] = Arr.makeBy(workers, () => ({ configs: [], load: NONE }));
  return pipe(
    Arr.reduce(Arr.sort(weighted, byHeaviestFirst), empty, withEntry),
    Arr.map((bucket) => bucket.configs),
    Arr.filter(Arr.isReadonlyArrayNonEmpty),
  );
};

const owningDirectory = (
  directories: ReadonlySet<string>,
  parentOf: (path: string) => string,
): ((file: string) => Option.Option<string>) => {
  const find = (directory: string): Option.Option<string> => {
    if (directories.has(directory)) {
      return Option.some(directory);
    }
    const parent = parentOf(directory);
    if (parent === directory) {
      return Option.none();
    }
    return find(parent);
  };
  return (file) => find(parentOf(file));
};

const weightsOf = Effect.fn(function* weightsOf(root: string, configs: readonly string[]) {
  const files = yield* RepositoryFiles;
  const sources = yield* files.matchingFiles(root, SOURCE_PATHSPECS);
  const directories = new Set(
    pipe(
      configs,
      Arr.map((config) => files.dirname(config)),
    ),
  );
  const owner = owningDirectory(directories, (path) => files.dirname(path));
  const counts = pipe(
    sources,
    Arr.flatMap((file) => Option.toArray(owner(files.join(root, file)))),
    Arr.groupBy((directory) => directory),
  );
  return pipe(
    configs,
    Arr.map((config): Weighted => ({
      config,
      weight:
        ONE +
        pipe(
          Rec.get(counts, files.dirname(config)),
          Option.map(Arr.length),
          Option.getOrElse(() => NONE),
        ),
    })),
  );
});

export const idleCores = Effect.fn(function* idleCores() {
  const before = sampleCpu();
  const ownBefore = cpuUsage();
  yield* Effect.sleep(SAMPLE_INTERVAL);
  const own = cpuUsage(ownBefore);
  const ownCores = (own.user + own.system) / MICROSECONDS_PER_SECOND / SAMPLE_SECONDS;
  const idle = idleCoresBetween(before, sampleCpu()) + ownCores;
  return Math.min(availableParallelism(), Math.ceil(idle));
});

export const workersFor = (projects: number, idle: number): number => {
  const affordable = Math.floor(availableMemory() / WORKER_BYTES);
  return Math.max(ONE, Math.min(projects, idle, affordable));
};

/** @hime5 hime5.parallel.worker-run */
export interface WorkerRun {
  readonly root: string;
  readonly configs: readonly string[];
  readonly self: SelfCommand;
  readonly workers: number;
}

/** @internal */
export const runWorkers = Effect.fn(function* runWorkers({
  root,
  configs,
  self,
  workers,
}: WorkerRun) {
  const weighted = yield* weightsOf(root, configs);
  yield* Effect.forEach(
    partitionedBy(weighted, workers),
    (assigned) =>
      mustSucceed({
        command: self.command,
        args: [...self.args, FACTS_COMMAND, root, ...assigned],
        detached: false,
      }),
    { concurrency: "unbounded", discard: true },
  );
});

/** @internal */
export const checkInWorkers = Effect.fn(function* checkInWorkers(run: WorkerRun) {
  yield* runWorkers(run);
  const computed = yield* readOutputs(run.root, run.configs);
  const facts = pipe(
    run.configs,
    Arr.flatMap((config) => Option.toArray(Option.fromUndefinedOr(computed.get(config)))),
    Arr.map((each) => each.result),
  );
  return yield* repositoryProblemsAt(run.root, facts);
});
