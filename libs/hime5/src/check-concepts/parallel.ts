import { argv, availableMemory, execArgv, execPath } from "node:process";

import { mustSucceed } from "@r_masseater/node-repo/process";
import { idleCoresBetween, sampleCpu } from "@r_masseater/repo-kit/load";
import { listConfigFiles } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Duration,
  Effect,
  Number as Num,
  Option,
  Order,
  Record as Rec,
  Schema,
  pipe,
} from "effect";

import { repositoryFactsOf } from "./check.ts";
import { projectFactsJson } from "./facts.ts";
import { factsFileOf } from "./record.ts";
import { repositoryProblemsAt } from "./repository-problems.ts";

/** @hime5 hime5.parallel.none */
const NONE = 0;

/** @hime5 hime5.parallel.one */
const ONE = 1;

/** @hime5 hime5.parallel.script-index */
const SCRIPT_INDEX = 1;

/** @hime5 hime5.parallel.sample-seconds */
const SAMPLE_SECONDS = 1;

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

const workersFor = Effect.fn(function* workersFor(projects: number) {
  const before = sampleCpu();
  yield* Effect.sleep(SAMPLE_INTERVAL);
  const idle = Math.floor(idleCoresBetween(before, sampleCpu()));
  const affordable = Math.floor(availableMemory() / WORKER_BYTES);
  return Math.max(ONE, Math.min(projects, idle, affordable));
});

const readFacts = Effect.fn(function* readFacts(root: string, config: string) {
  const files = yield* RepositoryFiles;
  const codec = yield* projectFactsJson(root);
  const file = yield* factsFileOf(root, config);
  const text = yield* Effect.flatMap(files.readFile(file), Effect.fromOption);
  yield* files.removeFile(file);
  return yield* Schema.decodeEffect(codec)(text);
});

/** @hime5 hime5.parallel.worker-run */
export interface WorkerRun {
  readonly root: string;
  readonly configs: readonly string[];
  readonly self: SelfCommand;
  readonly workers: number;
}

/** @internal */
export const factsInWorkers = Effect.fn(function* factsInWorkers({
  root,
  configs,
  self,
  workers,
}: WorkerRun) {
  const weighted = yield* weightsOf(root, configs);
  const partitions = partitionedBy(weighted, workers);
  yield* Effect.forEach(
    partitions,
    (assigned) =>
      mustSucceed({
        command: self.command,
        args: [...self.args, FACTS_COMMAND, root, ...assigned],
      }),
    { concurrency: "unbounded", discard: true },
  );
  return yield* Effect.forEach(configs, (config) => readFacts(root, config), {
    concurrency: 1,
  });
});

/** @internal */
export const checkInWorkers = Effect.fn(function* checkInWorkers(run: WorkerRun) {
  const facts = yield* factsInWorkers(run);
  return yield* repositoryProblemsAt(run.root, facts);
});

/** @internal */
export const projectFactsInParallel = Effect.fn(function* projectFactsInParallel(root: string) {
  const configs = yield* listConfigFiles(root);
  const workers = yield* workersFor(Num.max(ONE, configs.length));
  if (workers === ONE) {
    return yield* repositoryFactsOf(root);
  }
  return yield* factsInWorkers({ root, configs, self: currentCommand(), workers });
});

/** @internal */
export const checkRepositoryInParallel = Effect.fn(function* checkRepositoryInParallel(
  root: string,
) {
  const facts = yield* projectFactsInParallel(root);
  return yield* repositoryProblemsAt(root, facts);
});
