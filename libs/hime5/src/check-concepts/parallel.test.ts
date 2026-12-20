import { Array as Arr, Order, pipe } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { partitionedBy } from "./parallel.ts";
import type { Weighted } from "./parallel.ts";

/** @hime5 hime5.test.partition.projects */
const PROJECTS: readonly Weighted[] = [
  { config: "apps/small/tsconfig.json", weight: 3 },
  { config: "libs/large/tsconfig.json", weight: 40 },
  { config: "apps/medium/tsconfig.json", weight: 12 },
  { config: "libs/tiny/tsconfig.json", weight: 1 },
  { config: "tools/medium/tsconfig.json", weight: 12 },
];

/** @hime5 hime5.test.partition.workers */
const WORKERS = 3;

/** @hime5 hime5.test.partition.few */
const FEW = 2;

/** @hime5 hime5.test.partition.expected */
const EXPECTED = [
  ["libs/large/tsconfig.json"],
  ["apps/medium/tsconfig.json", "apps/small/tsconfig.json"],
  ["tools/medium/tsconfig.json", "libs/tiny/tsconfig.json"],
];

const sorted = (configs: readonly string[]): readonly string[] => Arr.sort(configs, Order.String);

const configsOf = (projects: readonly Weighted[]): readonly string[] =>
  sorted(
    pipe(
      projects,
      Arr.map((project) => project.config),
    ),
  );

describe("partitionedBy", () => {
  it("assigns every project to exactly one worker", () => {
    const partitions = partitionedBy(PROJECTS, WORKERS);

    expect(sorted(Arr.flatten(partitions))).toStrictEqual(configsOf(PROJECTS));
  });

  it("puts the heaviest project first and balances the rest", () => {
    expect(partitionedBy(PROJECTS, WORKERS)).toStrictEqual(EXPECTED);
  });

  it("starts no more workers than there are projects", () => {
    expect(partitionedBy(Arr.take(PROJECTS, FEW), WORKERS)).toHaveLength(FEW);
    expect(partitionedBy([], WORKERS)).toStrictEqual([]);
  });

  it("gives the same partition for the same projects in any order", () => {
    expect(partitionedBy(Arr.reverse(PROJECTS), WORKERS)).toStrictEqual(
      partitionedBy(PROJECTS, WORKERS),
    );
  });
});
