import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { dependingOn, findingsIn, jsonOf } from "./findings.test.support.ts";

/** @hime5 hime5.test.shape-flows.sorter-manifest */
const SORTER_MANIFEST = jsonOf({ name: "sorter", types: "./index.d.ts" });

const sorterWith = (manifest: string): Readonly<Record<string, string>> => ({
  "node_modules/sorter/package.json": manifest,
  "node_modules/sorter/index.d.ts": pipe(
    [
      'export type Order = "asc" | "desc";',
      "export interface Page { order: Order; limit: number; offset: number; cursor: string }",
      "export declare function applyWindow(window: { order: Order; limit: number; offset: number }): void;",
      "",
    ],
    Arr.join("\n"),
  ),
});

/** @hime5 hime5.test.shape-flows.schema-struct-and-slots */
const reportsSchemaStructAndInlineSlotFlows = Effect.gen(
  function* reportsSchemaStructAndInlineSlotFlows() {
    const sorterManifest = yield* SORTER_MANIFEST;
    const packageJson = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))({
      name: "fixture",
      dependencies: { effect: "4.0.0", sorter: "1.0.0" },
    });
    const findings = yield* findingsIn({
      ...sorterWith(sorterManifest),
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import { Schema } from "effect";',
          'import { applyWindow, type Order } from "sorter";',
          'export const OrderSchema: Schema.Schema<Order> = Schema.Literals(["asc", "desc"]);',
          "/** @hime5 a.copied-struct */",
          "export const CopiedStruct = Schema.Struct({",
          "  order: OrderSchema,",
          "  limit: Schema.Number,",
          "  offset: Schema.Number,",
          "  cursor: Schema.String,",
          "});",
          "/** @hime5 a.inline-window */",
          "export interface InlineWindow {",
          "  readonly order: Order;",
          "  readonly limit: number;",
          "  readonly offset: number;",
          "}",
          "export const run = (window: InlineWindow): void => applyWindow(window);",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual(["src/a.ts:5 library-shape", "src/a.ts:12 library-shape"]);
  },
);

/** @hime5 hime5.test.shape-flows.discriminated-union */
const reportsDiscriminatedUnionCopyingLibraryShape = Effect.gen(
  function* reportsDiscriminatedUnionCopyingLibraryShape() {
    const sorterManifest = yield* SORTER_MANIFEST;
    const packageJson = yield* dependingOn("sorter");
    const findings = yield* findingsIn({
      ...sorterWith(sorterManifest),
      "package.json": packageJson,
      "src/u.ts": pipe(
        [
          'import type { Order } from "sorter";',
          "export type Action =",
          '  | { readonly kind: "reset" }',
          "  | { readonly order: Order; readonly limit: number; readonly offset: number };",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual(["src/u.ts:4 library-shape"]);
  },
);

layer(fixtureLayer)("library-shape for Schema.Struct, unions, and slots", (it) => {
  it.effect(
    "reports Schema.Struct copying a library shape and local shapes flowing into inline library slots",
    () => reportsSchemaStructAndInlineSlotFlows,
  );

  it.effect(
    "reports discriminated union object members copying a library shape",
    () => reportsDiscriminatedUnionCopyingLibraryShape,
  );
});
