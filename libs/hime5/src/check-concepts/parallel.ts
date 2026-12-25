import { availableParallelism } from "node:os";
import { availableMemory, cpuUsage } from "node:process";

import { idleCoresBetween, sampleCpu } from "@r_masseater/repo-kit/load";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Duration, Effect, Option, Order, Record as Rec, pipe } from "effect";

import { typeScriptPathspecs } from "#/source-files.ts";

/** @hime5 hime5.parallel.none */
const NONE = 0;

/** @hime5 hime5.parallel.one */
const ONE = 1;

/** @hime5 hime5.parallel.sample-seconds */
const SAMPLE_SECONDS = 1;

/** @hime5 hime5.parallel.microseconds-per-second */
const MICROSECONDS_PER_SECOND = 1_000_000;

/** @hime5 hime5.parallel.sample-interval */
const SAMPLE_INTERVAL = Duration.seconds(SAMPLE_SECONDS);

/** @hime5 hime5.parallel.worker-bytes */
const WORKER_BYTES = 2_147_483_648;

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

export const weightsOf = Effect.fn(function* weightsOf(root: string, configs: readonly string[]) {
  const files = yield* RepositoryFiles;
  const sources = yield* files.matchingFiles(root, typeScriptPathspecs());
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
