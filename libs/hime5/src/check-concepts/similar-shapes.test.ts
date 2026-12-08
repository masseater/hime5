import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Array as Arr, pipe } from "effect";
import { expect } from "vite-plus/test";

import { similarPairsIn } from "./findings.test.support.ts";

/** @hime5 hime5.test.similar-shapes.lists-types-with-nearly-the-same-properties */
const listsTypesWithNearlyTheSameProperties = Effect.gen(
  function* listsTypesWithNearlyTheSameProperties() {
    const pairs = yield* similarPairsIn({
      "src/a.ts": pipe(
        [
          "/** @hime5 a.report */",
          "export interface Report {",
          "  readonly line: number;",
          "  readonly column: number;",
          "  readonly message: string;",
          "}",
          "/** @hime5 a.size */",
          "export interface Size {",
          "  readonly width: number;",
          "  readonly height: number;",
          "  readonly depth: number;",
          "}",
          "",
        ],
        Arr.join("\n"),
      ),
      "src/b.ts": pipe(
        [
          "/** @hime5 b.finding */",
          "export type Finding = {",
          "  readonly line: number;",
          "  readonly column: number;",
          "  readonly message: string;",
          "  readonly rule: string;",
          "};",
          "/** @hime5 b.box */",
          "export interface Box {",
          "  readonly width: number;",
          "  readonly height: string;",
          "  readonly depth: number;",
          "}",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(pairs).toStrictEqual(["a.report ~ b.finding"]);
  },
);

/** @hime5 hime5.test.similar-shapes.compares-only-own-properties */
const comparesOnlyOwnProperties = Effect.gen(function* comparesOnlyOwnProperties() {
  const pairs = yield* similarPairsIn({
    "src/a.ts": pipe(
      [
        "/** @hime5 a.report */",
        "export interface Report {",
        "  readonly line: number;",
        "  readonly column: number;",
        "  readonly message: string;",
        "}",
        "/** @hime5 a.finding */",
        "export interface Finding extends Report {",
        "  readonly rule: string;",
        "}",
        "/** @hime5 a.place */",
        'export type Place = Pick<Report, "line" | "column">;',
        "",
      ],
      Arr.join("\n"),
    ),
    "src/a.test.ts": pipe(
      [
        "/** @hime5 a.test.report */",
        "export interface TestReport {",
        "  readonly line: number;",
        "  readonly column: number;",
        "  readonly message: string;",
        "}",
        "",
      ],
      Arr.join("\n"),
    ),
  });

  expect(pairs).toStrictEqual([]);
});

layer(fixtureLayer)("similar shapes", (it) => {
  it.effect(
    "lists types whose own properties are nearly the same",
    () => listsTypesWithNearlyTheSameProperties,
  );

  it.effect("compares only properties a type declares itself", () => comparesOnlyOwnProperties);
});
