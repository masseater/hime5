import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Array as Arr, pipe } from "effect";
import { expect } from "vite-plus/test";

import { dependingOn, findingsIn, jsonOf } from "./findings.test.support.ts";

/** @hime5 hime5.test.library-owners.sorter-manifest Package manifest of a fixture library whose declarations export the sort order and page types. */
const SORTER_MANIFEST = jsonOf({ name: "sorter", types: "./index.d.ts" });

const sorterWith = (manifest: string): Readonly<Record<string, string>> => ({
  "node_modules/sorter/package.json": manifest,
  "node_modules/sorter/index.d.ts": pipe(
    [
      'export type Order = "asc" | "desc";',
      "export declare function sort(order: Order): void;",
      'export declare function move(direction: "up" | "down"): void;',
      "export interface Page { order: Order; limit: number; offset: number; cursor: string }",
      "export interface Contract { paths: any; ids: any; routes: unknown }",
      "export interface Style extends Page {}",
      "export declare function same<T>(left: T, right: T): void;",
      "export type Kind = 0 | 1 | 2 | 100;",
      "",
    ],
    Arr.join("\n"),
  ),
});

/** @hime5 hime5.test.library-owners.billing-manifest Package manifest of a fixture library that exports its types through a namespace. */
const BILLING_MANIFEST = jsonOf({ name: "billing", types: "./index.d.ts" });

const billingWith = (manifest: string): Readonly<Record<string, string>> => ({
  "node_modules/billing/package.json": manifest,
  "node_modules/billing/index.d.ts": pipe(
    [
      "declare class Billing {}",
      "declare namespace Billing {",
      "  namespace Invoice {",
      '    type CollectionMethod = "charge_automatically" | "send_invoice";',
      "  }",
      "}",
      "export = Billing;",
      "",
    ],
    Arr.join("\n"),
  ),
});

/** @hime5 hime5.test.library-owners.reports-restated-sets Checks that literal unions restating a library's exported set, even a namespaced one, are reported in the importing file. */
const reportsSetsThatRestateAnExportedLibraryT = Effect.gen(
  function* reportsSetsThatRestateAnExportedLibraryT() {
    const sorterManifest = yield* SORTER_MANIFEST;
    const billingManifest = yield* BILLING_MANIFEST;
    const packageJson = yield* dependingOn("sorter", "billing");
    const findings = yield* findingsIn({
      ...sorterWith(sorterManifest),
      ...billingWith(billingManifest),
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import type { Order } from "sorter";',
          'import type Billing from "billing";',
          'export type Direction = "desc" | "asc";',
          'export type Method = "charge_automatically" | "send_invoice";',
          "export type Used = [Order, Billing];",
          "",
        ],
        Arr.join("\n"),
      ),
      "src/b.ts": 'export type Sorting = "asc" | "desc";\n',
    });

    expect(findings).toStrictEqual([
      "src/a.ts:3 library-value-set",
      "src/a.ts:4 library-value-set",
    ]);
  },
);

/** @hime5 hime5.test.library-owners.reports-set-flowing-into-slot Checks that a local union passed into a library function's inline parameter type is reported. */
const namesTheLibrarySlotASetFlowsIntoEvenAnIn = Effect.gen(
  function* namesTheLibrarySlotASetFlowsIntoEvenAnIn() {
    const sorterManifest = yield* SORTER_MANIFEST;
    const packageJson = yield* dependingOn("sorter");
    const findings = yield* findingsIn({
      ...sorterWith(sorterManifest),
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import { move } from "sorter";',
          'type Step = "up" | "down";',
          "export const go = (step: Step): void => move(step);",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual(["src/a.ts:2 library-value-set"]);
  },
);

/** @hime5 hime5.test.library-owners.accepts-derived-sets Checks that a type extracted from the library's own type and literals passed straight to it are accepted. */
const acceptsSetsDerivedFromTheLibraryTypeAndL = Effect.gen(
  function* acceptsSetsDerivedFromTheLibraryTypeAndL() {
    const sorterManifest = yield* SORTER_MANIFEST;
    const packageJson = yield* dependingOn("sorter");
    const findings = yield* findingsIn({
      ...sorterWith(sorterManifest),
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import { sort, type Order } from "sorter";',
          'export type Ascending = Extract<Order, "asc">;',
          'sort("asc");',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 hime5.test.library-owners.reports-copied-shapes Checks that interfaces and type literals copying a library interface's fields are reported, while picks, own shapes and module augmentations are not. */
const reportsObjectShapesCopiedFromALibraryTyp = Effect.gen(
  function* reportsObjectShapesCopiedFromALibraryTyp() {
    const sorterManifest = yield* SORTER_MANIFEST;
    const packageJson = yield* dependingOn("sorter");
    const findings = yield* findingsIn({
      ...sorterWith(sorterManifest),
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import type { Order, Page } from "sorter";',
          "export interface Copied { order: Order; limit: number; offset: number; cursor: string }",
          "export type Picked = { order: Order; limit: number; offset: number };",
          'export type Derived = Pick<Page, "order" | "limit" | "offset">;',
          "export interface Own { order: Order; limit: number; total: number }",
          `type Variables = Readonly<Record<\`--\${string}\`, string>>;`,
          'declare module "sorter" {',
          "  interface Style extends Partial<Variables> {}",
          "}",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual(["src/a.ts:2 library-shape", "src/a.ts:3 library-shape"]);
  },
);

/** @hime5 hime5.test.library-owners.accepts-tied-schemas Checks that only a schema copying a library shape without a satisfies clause or annotation is reported. */
const acceptsSchemasTiedToALibraryType = Effect.gen(function* acceptsSchemasTiedToALibraryType() {
  const sorterManifest = yield* SORTER_MANIFEST;
  const packageJson = yield* dependingOn("sorter");
  const findings = yield* findingsIn({
    ...sorterWith(sorterManifest),
    "package.json": packageJson,
    "src/a.ts": pipe(
      [
        'import type { Order, Page } from "sorter";',
        "interface Decoder<T> { readonly Type: T }",
        "declare function struct<T>(fields: T): Decoder<T>;",
        "declare const order: Order;",
        "declare const count: number;",
        "declare const text: string;",
        "export const Copied = struct({ order, limit: count, offset: count, cursor: text });",
        "export const Tied = struct({ order, limit: count, offset: count }) satisfies Decoder<",
        '  Pick<Page, "order" | "limit" | "offset">',
        ">;",
        "export const Annotated: Decoder<Page> = struct({",
        "  order,",
        "  limit: count,",
        "  offset: count,",
        "  cursor: text,",
        "});",
        "",
      ],
      Arr.join("\n"),
    ),
  });

  expect(findings).toStrictEqual(["src/a.ts:7 library-shape"]);
});

/** @hime5 hime5.test.library-owners.accepts-key-selections Checks that key picks and implementations of loosely typed library contracts are accepted. */
const acceptsKeySelectionsAndLooseLibraryContr = Effect.gen(
  function* acceptsKeySelectionsAndLooseLibraryContr() {
    const sorterManifest = yield* SORTER_MANIFEST;
    const packageJson = yield* dependingOn("sorter");
    const findings = yield* findingsIn({
      ...sorterWith(sorterManifest),
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import type { Page } from "sorter";',
          "interface Entry { slug: string; category: string; title: string }",
          'export type Key = Pick<Entry, "slug" | "category">;',
          'export type Window = Omit<Page, "order" | "cursor">;',
          "",
        ],
        Arr.join("\n"),
      ),
      "src/b.ts": pipe(
        [
          'import type { Entry } from "./c.ts";',
          'export type Key = Pick<Entry, "slug" | "category">;',
          'export interface Routes { paths: "/" | "/feed"; ids: "root" | "feed"; routes: string }',
          "",
        ],
        Arr.join("\n"),
      ),
      "src/c.ts": "export interface Entry { slug: string; category: string; title: string }\n",
    });

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 hime5.test.library-owners.ignores-coincidences Checks that generic slots, numeric tuples matching a library union and files without type checking produce no findings. */
const ignoresGenericSlotsNumericCoincidencesA = Effect.gen(
  function* ignoresGenericSlotsNumericCoincidencesA() {
    const sorterManifest = yield* SORTER_MANIFEST;
    const packageJson = yield* dependingOn("sorter");
    const findings = yield* findingsIn({
      ...sorterWith(sorterManifest),
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import { same } from "sorter";',
          'type State = "open" | "done";',
          "export const check = (state: State): void => same(state, state);",
          "export const SCALE = [0, 100] as const;",
          "",
        ],
        Arr.join("\n"),
      ),
      "src/generated.ts": pipe(
        [
          "// @ts-nocheck",
          'export type Paths = "/" | "/feed";',
          'export type To = "/" | "/feed";',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([]);
  },
);

layer(fixtureLayer)("dependency types", (it) => {
  it.effect(
    "reports sets that restate a type of a library the file imports",
    () => reportsSetsThatRestateAnExportedLibraryT,
  );

  it.effect(
    "names the library slot a set flows into, even an inline parameter type",
    () => namesTheLibrarySlotASetFlowsIntoEvenAnIn,
  );

  it.effect(
    "accepts sets derived from the library type and literals passed to it",
    () => acceptsSetsDerivedFromTheLibraryTypeAndL,
  );

  it.effect(
    "reports object shapes copied from a library type",
    () => reportsObjectShapesCopiedFromALibraryTyp,
  );

  it.effect("accepts schemas tied to a library type", () => acceptsSchemasTiedToALibraryType);

  it.effect(
    "accepts key selections and implementations of loose library contracts",
    () => acceptsKeySelectionsAndLooseLibraryContr,
  );

  it.effect(
    "ignores generic library slots, numeric coincidences and files without type checking",
    () => ignoresGenericSlotsNumericCoincidencesA,
  );
});
