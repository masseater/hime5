import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Number as Num, Option, Order, Predicate, pipe } from "effect";
import { array, integer, nat, record } from "fast-check";

import { partitionedBy } from "./parallel.ts";
import type { Weighted } from "./parallel.ts";

/** @hime5 hime5.test.partition.runs */
const RUNS = 200;

/** @hime5 hime5.test.partition.one */
const ONE = 1;

/** @hime5 hime5.test.partition.none */
const NONE = 0;

/** @hime5 hime5.test.partition.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 hime5.test.partition.most-weight */
const MOST_WEIGHT = 40;

/** @hime5 hime5.test.partition.most-projects */
const MOST_PROJECTS = 12;

/** @hime5 hime5.test.partition.most-workers */
const MOST_WORKERS = 6;

/** @hime5 hime5.test.partition.plan */
interface Plan {
  readonly weights: readonly number[];
  readonly workers: number;
  readonly shift: number;
}

/** @hime5 hime5.test.partition.expected */
interface Expected {
  readonly configs: readonly string[];
  readonly partitions: number;
}

/** @hime5 hime5.test.partition.partitions */
type Partitions = readonly (readonly string[])[];

const projectsOf = (weights: readonly number[]): readonly Weighted[] =>
  pipe(
    weights,
    Arr.map((weight, index) => ({ config: `projects/${String(index)}/tsconfig.json`, weight })),
  );

const configsOf = (projects: readonly Weighted[]): readonly string[] =>
  Arr.sort(
    pipe(
      projects,
      Arr.map(({ config }) => config),
    ),
    Order.String,
  );

const isPartition = (value: unknown): value is readonly string[] =>
  Arr.isArray(value) && pipe(value, Arr.every(Predicate.isString));

const isPartitions = (value: unknown): value is Partitions =>
  Arr.isArray(value) && pipe(value, Arr.every(isPartition));

const partitionsAt = (observations: readonly Observation[], checkpoint: string): Partitions =>
  pipe(
    observations,
    Arr.findFirst((observation) => observation.checkpoint === checkpoint),
    Option.map(({ value }) => value),
    Option.filter(isPartitions),
    Option.getOrElse((): Partitions => []),
  );

const weightsIn = (projects: readonly Weighted[], held: readonly string[]): readonly number[] =>
  pipe(
    projects,
    Arr.filter(({ config }) => Arr.contains(held, config)),
    Arr.map(({ weight }) => weight),
  );

const leastOf = (values: readonly number[]): number =>
  Arr.match(values, { onEmpty: () => NONE, onNonEmpty: Arr.min(Num.Order) });

const balanceOf = (projects: readonly Weighted[], partitions: Partitions): Verdict => {
  const weights = pipe(
    partitions,
    Arr.map((held) => weightsIn(projects, held)),
  );
  const least = leastOf(pipe(weights, Arr.map(Num.sumAll)));
  const isFair = pipe(
    weights,
    Arr.every((held) => Num.sumAll(held) - leastOf(held) <= least),
  );
  if (isFair) {
    return pass;
  }
  return violation("partitions", "a worker holds more than it has to", "balanced load");
};

/** @hime5 hime5.test.partition.weight */
const weightArb = integer({ min: ONE, max: MOST_WEIGHT });

oracleProperty<Plan, Expected>({
  id: "hime5.parallel.partitions",
  owns: ["src/check-concepts/parallel.ts#partitionedBy"],
  law: {
    statement:
      "partitionedBy gives every project to exactly one worker, starts as many workers as asked but no more than there are projects, leaves no worker whose load without its lightest project exceeds the load of another worker, and gives the same partition whatever order the projects come in.",
    authority: "libs/hime5/AGENTS.md",
    limits: "Up to twelve projects with weights from one to forty and one to six workers.",
  },
  histories: {
    arbitrary: record({
      weights: array(weightArb, { maxLength: MOST_PROJECTS }),
      workers: integer({ min: ONE, max: MOST_WORKERS }),
      shift: nat({ max: MOST_PROJECTS }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ weights, workers }) => ({
    configs: configsOf(projectsOf(weights)),
    partitions: Math.min(workers, weights.length),
  }),
  driver: ({ weights, workers, shift }, observe) => {
    const projects = projectsOf(weights);
    const reordered = Arr.rotate(Arr.reverse(projects), shift);
    observe("partitions", partitionedBy(projects, workers));
    observe("reordered", partitionedBy(reordered, workers));
  },
  check: ({ weights }, observations, expected) => {
    const partitions = partitionsAt(observations, "partitions");
    const assigned = Arr.sort(Arr.flatten(partitions), Order.String);
    const reordered = partitionsAt(observations, "reordered");
    return (
      differs("partitions", "every project once", assigned, expected.configs) ??
      differs("partitions", "worker count", partitions.length, expected.partitions) ??
      differs("reordered", "order free", reordered, partitions) ??
      balanceOf(projectsOf(weights), partitions)
    );
  },
});
