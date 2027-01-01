import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Record as Rec, Schema, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import type { Problem } from "#/types.ts";

import { readRepository } from "./reading.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.library-owners.default-files */
const defaultFiles = Effect.gen(function* defaultFiles() {
  const packageJson = yield* stringifyUnknown({ name: "fixture" });
  const tsconfig = yield* stringifyUnknown({
    compilerOptions: {
      strict: true,
      module: "nodenext",
      moduleResolution: "nodenext",
      target: "esnext",
      noEmit: true,
      skipLibCheck: true,
    },
    include: ["src"],
  });
  return { "package.json": packageJson, "tsconfig.json": tsconfig };
});

const fixtureRepository = Effect.fn(function* fixtureRepository(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const defaults = yield* defaultFiles;
  const root = yield* directoryWith({ ...defaults, ...files });
  yield* fixtures.symlink(
    repositoryFiles.resolve(import.meta.dirname, "..", "..", "node_modules", "effect"),
    repositoryFiles.join(root, "node_modules", "effect"),
  );
  return root;
});

const jsonOf = (value: unknown): Effect.Effect<string, Schema.SchemaError> =>
  stringifyUnknown(value);

const dependingOn = (...names: readonly string[]): Effect.Effect<string, Schema.SchemaError> =>
  stringifyUnknown({
    name: "fixture",
    dependencies: pipe(
      names,
      Arr.map((name): readonly [string, string] => [name, "1.0.0"]),
      Rec.fromEntries,
    ),
  });

const problemsIn = Effect.fn(function* problemsIn(files: Readonly<Record<string, string>>) {
  const fixtures = yield* FixtureFiles;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const { problems } = yield* readRepository(root);
  return problems;
});

const findingsWhere = Effect.fn(function* findingsWhere(
  files: Readonly<Record<string, string>>,
  kept: (problem: Problem) => boolean,
) {
  const problems = yield* problemsIn(files);
  return pipe(
    problems,
    Arr.filter(kept),
    Arr.map((problem) => `${problem.file}:${String(problem.line)} ${problem.rule}`),
  );
});

const isConceptTag = (problem: Problem): boolean => problem.rule === "concept-tag";

const findingsIn = (files: Readonly<Record<string, string>>): ReturnType<typeof findingsWhere> =>
  findingsWhere(files, (problem) => !isConceptTag(problem));

/** @hime5 hime5.test.library-owners.sorter-manifest */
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

/** @hime5 hime5.test.library-owners.billing-manifest */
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

/** @hime5 hime5.test.library-owners.reports-restated-sets */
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

/** @hime5 hime5.test.library-owners.reports-set-flowing-into-slot */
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

/** @hime5 hime5.test.library-owners.accepts-derived-sets */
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

/** @hime5 hime5.test.library-owners.reports-copied-shapes */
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

/** @hime5 hime5.test.library-owners.accepts-tied-schemas */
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

/** @hime5 hime5.test.library-owners.accepts-key-selections */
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

/** @hime5 hime5.test.library-owners.ignores-coincidences */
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

const lines = (...text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));

/** @hime5 hime5.test.hand-lists.reports-names-that-modules-declare-one-by-one */
const reportsNamesThatModulesDeclareOneByOne = Effect.gen(
  function* reportsNamesThatModulesDeclareOneByOne() {
    const findings = yield* findingsIn({
      "src/checks/alpha.ts": lines('export const RULE = "alpha-check";'),
      "src/checks/beta.ts": lines('export const RULE = "beta-check";'),
      "src/rule-name.ts": lines('export type RuleName = "alpha-check" | "beta-check";'),
    });

    expect(findings).toStrictEqual(["src/rule-name.ts:1 hand-written-names"]);
  },
);

/** @hime5 hime5.test.hand-lists.accepts-names-typed-with-the-list */
const acceptsNamesTypedWithTheList = Effect.gen(function* acceptsNamesTypedWithTheList() {
  const findings = yield* findingsIn({
    "src/checks/alpha.ts": lines(
      'import type { RuleName } from "../rule-name.ts";',
      'export const RULE: RuleName = "alpha-check";',
    ),
    "src/checks/beta.ts": lines(
      'import type { RuleName } from "../rule-name.ts";',
      'export const RULE: RuleName = "beta-check";',
    ),
    "src/rule-name.ts": lines('export type RuleName = "alpha-check" | "beta-check";'),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 hime5.test.hand-lists.ignores-names-used-inside-functions */
const ignoresNamesUsedInsideFunctions = Effect.gen(function* ignoresNamesUsedInsideFunctions() {
  const findings = yield* findingsIn({
    "src/alpha.ts": lines('export const pick = () => ({ effort: "low" });'),
    "src/beta.ts": lines('export const other = () => ({ level: "high" });'),
    "src/priority.ts": lines('export type Priority = "high" | "low";'),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 hime5.test.hand-lists.ignores-names-inside-data-records */
const ignoresNamesInsideDataRecords = Effect.gen(function* ignoresNamesInsideDataRecords() {
  const findings = yield* findingsIn({
    "src/alpha.ts": lines('export const ITEMS = [{ effort: "low" }, { effort: "mid" }];'),
    "src/beta.ts": lines('export const ROWS = [{ level: "high" }];'),
    "src/priority.ts": lines('export type Priority = "high" | "low";'),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 hime5.test.hand-lists.reports-a-part-of-another-list */
const reportsAPartOfAnotherList = Effect.gen(function* reportsAPartOfAnotherList() {
  const findings = yield* findingsIn({
    "src/sort.ts": lines(
      'export type Direction = "asc" | "desc" | "none";',
      'export type Sorted = "asc" | "desc";',
    ),
  });

  expect(findings).toStrictEqual(["src/sort.ts:2 hand-written-names"]);
});

/** @hime5 hime5.test.hand-lists.accepts-a-selection-from-another-list */
const acceptsASelectionFromAnotherList = Effect.gen(function* acceptsASelectionFromAnotherList() {
  const findings = yield* findingsIn({
    "src/sort.ts": lines(
      'export type Direction = "asc" | "desc" | "none";',
      'export type Sorted = Exclude<Direction, "none">;',
      'export type Early = Extract<Direction, "asc" | "desc">;',
    ),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 hime5.test.hand-lists.reports-lists-that-enumerate-a-directory */
const reportsListsThatEnumerateADirectory = Effect.gen(
  function* reportsListsThatEnumerateADirectory() {
    const findings = yield* findingsIn({
      "src/apps/one/index.ts": lines("export const one = 1;"),
      "src/apps/two/index.ts": lines("export const two = 2;"),
      "src/apps.ts": lines('export const APPS = ["apps/one", "apps/two"] as const;'),
    });

    expect(findings).toStrictEqual(["src/apps.ts:1 hand-written-names"]);
  },
);

/** @hime5 hime5.test.hand-lists.accepts-named-files-among-other-entries */
const acceptsNamedFilesAmongOtherEntries = Effect.gen(
  function* acceptsNamedFilesAmongOtherEntries() {
    const findings = yield* findingsIn({
      "Cargo.toml": lines("[workspace]"),
      "mise.toml": lines("[tools]"),
      "rustfmt.toml": lines("edition = 2024"),
      "taplo.toml": lines("[formatting]"),
      "src/inputs.ts": lines('export const INPUTS = ["Cargo.toml", "mise.toml"] as const;'),
    });

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 hime5.test.hand-lists.ignores-lists-in-modules-that-do-not-import-each-other */
const ignoresListsInModulesThatDoNotImportEachOther = Effect.gen(
  function* ignoresListsInModulesThatDoNotImportEachOther() {
    const findings = yield* findingsIn({
      "src/query.ts": lines('export type QueryConfig = "recommended" | "strict" | "flat";'),
      "src/router.ts": lines('export type RouterConfig = "recommended" | "flat";'),
    });

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 hime5.test.hand-lists.reports-types-the-language-declares */
const reportsTypesTheLanguageDeclares = Effect.gen(function* reportsTypesTheLanguageDeclares() {
  const findings = yield* findingsIn({
    "src/handles.ts": lines(
      'export const HANDLES = ["HTMLElement", "Worker", "ReadableStream"] as const;',
    ),
  });

  expect(findings).toStrictEqual(["src/handles.ts:1 hand-written-names"]);
});

/** @hime5 hime5.test.hand-lists.reports-types-a-package-declares */
const reportsTypesAPackageDeclares = Effect.gen(function* reportsTypesAPackageDeclares() {
  const manifest = yield* jsonOf({ name: "markup", types: "./index.d.ts" });
  const packageJson = yield* dependingOn("markup");
  const findings = yield* findingsIn({
    "node_modules/markup/package.json": manifest,
    "node_modules/markup/index.d.ts": lines(
      "export interface AnyNode { kind: string }",
      "export interface Fragment<Child> { children: Child[] }",
      "export declare function parse(text: string): AnyNode;",
    ),
    "package.json": packageJson,
    "src/skipped.ts": lines(
      'export const SKIPPED = [{ reason: "markup", types: ["AnyNode", "Fragment"] }];',
    ),
  });

  expect(findings).toStrictEqual(["src/skipped.ts:1 hand-written-names"]);
});

/** @hime5 hime5.test.hand-lists.accepts-tags-of-the-types-a-package-declares */
const acceptsTagsOfTheTypesAPackageDeclares = Effect.gen(
  function* acceptsTagsOfTheTypesAPackageDeclares() {
    const manifest = yield* jsonOf({ name: "tree", types: "./index.d.ts" });
    const packageJson = yield* dependingOn("tree");
    const findings = yield* findingsIn({
      "node_modules/tree/package.json": manifest,
      "node_modules/tree/index.d.ts": lines(
        'export interface Leaf { type: "Leaf" }',
        'export interface Branch { type: "Branch"; children: Leaf[] }',
        'export type Flow = "Stream" | "Batch";',
        "export interface Stream { size: number }",
        "export interface Batch { size: number }",
      ),
      "package.json": packageJson,
      "src/kinds.ts": lines(
        'export const KINDS = ["Leaf", "Branch"];',
        'export const FLOWS: readonly string[] = ["Stream", "Batch"];',
      ),
    });

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 hime5.test.hand-lists.reports-a-list-that-is-half-outside-types */
const reportsAListThatIsHalfOutsideTypes = Effect.gen(
  function* reportsAListThatIsHalfOutsideTypes() {
    const findings = yield* findingsIn({
      "src/handles.ts": lines(
        'export const HANDLES: readonly string[] = ["HTMLElement", "Worker", "Gadget", "Widget"];',
      ),
    });

    expect(findings).toStrictEqual(["src/handles.ts:1 hand-written-names"]);
  },
);

/** @hime5 hime5.test.hand-lists.accepts-names-that-no-type-declares */
const acceptsNamesThatNoTypeDeclares = Effect.gen(function* acceptsNamesThatNoTypeDeclares() {
  const findings = yield* findingsIn({
    "src/levels.ts": lines(
      'export const LEVELS = ["Gentle", "Harsh", "parse"] as const;',
      'export const MIXED = ["HTMLElement", "gadget", "widget"] as const;',
    ),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 hime5.test.hand-lists.accepts-a-list-that-names-one-type */
const acceptsAListThatNamesOneType = Effect.gen(function* acceptsAListThatNamesOneType() {
  const findings = yield* findingsIn({
    "src/mark.ts": lines('export type Mark = "Text" | "heading" | "quote";'),
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("hand-written names", (it) => {
  it.effect(
    "reports names that modules declare one by one",
    () => reportsNamesThatModulesDeclareOneByOne,
  );

  it.effect("accepts names typed with the list", () => acceptsNamesTypedWithTheList);

  it.effect("ignores names used inside functions", () => ignoresNamesUsedInsideFunctions);

  it.effect("ignores names inside data records", () => ignoresNamesInsideDataRecords);

  it.effect("reports a part of another list", () => reportsAPartOfAnotherList);

  it.effect(
    "ignores lists in modules that do not import each other",
    () => ignoresListsInModulesThatDoNotImportEachOther,
  );

  it.effect("accepts a selection from another list", () => acceptsASelectionFromAnotherList);

  it.effect("reports lists that enumerate a directory", () => reportsListsThatEnumerateADirectory);

  it.effect("accepts named files among other entries", () => acceptsNamedFilesAmongOtherEntries);
});

layer(fixtureLayer)("hand-written names of outside types", (it) => {
  it.effect("reports types the language declares", () => reportsTypesTheLanguageDeclares);

  it.effect("reports types a package declares", () => reportsTypesAPackageDeclares);

  it.effect(
    "accepts tags of the types a package declares",
    () => acceptsTagsOfTheTypesAPackageDeclares,
  );

  it.effect("reports a list that is half outside types", () => reportsAListThatIsHalfOutsideTypes);

  it.effect("accepts names that no type declares", () => acceptsNamesThatNoTypeDeclares);

  it.effect("accepts a list that names one type", () => acceptsAListThatNamesOneType);
});

/** @hime5 hime5.test.library-export-assignment.remap-manifest */
const REMAP_MANIFEST = jsonOf({ name: "remap", types: "./index.d.cts" });

/** @hime5 hime5.test.library-export-assignment.reads-function-export */
const readsLibrariesThatExportAFunctionDeclaration = Effect.gen(
  function* readsLibrariesThatExportAFunctionDeclaration() {
    const remapManifest = yield* REMAP_MANIFEST;
    const packageJson = yield* dependingOn("remap");
    const findings = yield* findingsIn({
      "node_modules/remap/package.json": remapManifest,
      "node_modules/remap/index.d.cts":
        'export = function remap(mode: "loose" | "strict"): void;\n',
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import remap = require("remap");',
          'type Mode = "strict" | "loose";',
          "export const run = (mode: Mode): void => remap(mode);",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual(["src/a.ts:2 library-value-set"]);
  },
);

layer(fixtureLayer)("export assignments", (it) => {
  it.effect(
    "reads a library whose export= is a function declaration instead of an alias",
    () => readsLibrariesThatExportAFunctionDeclaration,
  );
});

/** @hime5 hime5.test.library-types.ignores-lib-utilities */
const ignoresUtilityTypesOfTheTypeScriptLib = Effect.gen(
  function* ignoresUtilityTypesOfTheTypeScriptLib() {
    const packageJson = yield* dependingOn();
    const findings = yield* findingsIn({
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'export type Reason = "auth" | "quota";',
          "interface Stalled { reason?: Reason }",
          "declare const reason: Reason;",
          'export const take = (value: NonNullable<Stalled["reason"]>): string => value;',
          "take(reason);",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([]);
  },
);

layer(fixtureLayer)("dependency types of the TypeScript lib", (it) => {
  it.effect(
    "ignores utility types of the TypeScript lib",
    () => ignoresUtilityTypesOfTheTypeScriptLib,
  );
});

/** @hime5 hime5.test.shape-flows.sorter-manifest */
const SHAPE_SORTER_MANIFEST = jsonOf({ name: "sorter", types: "./index.d.ts" });

const shapeSorterWith = (manifest: string): Readonly<Record<string, string>> => ({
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
    const sorterManifest = yield* SHAPE_SORTER_MANIFEST;
    const packageJson = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))({
      name: "fixture",
      dependencies: { effect: "4.0.0", sorter: "1.0.0" },
    });
    const findings = yield* findingsIn({
      ...shapeSorterWith(sorterManifest),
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
    const sorterManifest = yield* SHAPE_SORTER_MANIFEST;
    const packageJson = yield* dependingOn("sorter");
    const findings = yield* findingsIn({
      ...shapeSorterWith(sorterManifest),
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

/** @hime5 hime5.test.upstream-owners.manifest */
const UPSTREAM_MANIFEST = jsonOf({ name: "@r_masseater/upstream-pkg", types: "./index.d.ts" });

const upstreamWith = (manifest: string): Readonly<Record<string, string>> => ({
  "node_modules/@r_masseater/upstream-pkg/package.json": manifest,
  "node_modules/@r_masseater/upstream-pkg/index.d.ts": pipe(
    [
      "/** @hime5 upstream.status */",
      'export declare const UPSTREAM_STATUSES: readonly ["open", "closed"];',
      "export type UpstreamStatus = (typeof UPSTREAM_STATUSES)[number];",
      "/** @hime5 upstream.record */",
      "export interface UpstreamRecord {",
      "  readonly status: UpstreamStatus;",
      "}",
      "",
    ],
    Arr.join("\n"),
  ),
});

/** @hime5 hime5.test.upstream-owners.duplicate-id */
const reportsDuplicateConceptIdAgainstUpstreamDts = Effect.gen(
  function* reportsDuplicateConceptIdAgainstUpstreamDts() {
    const manifest = yield* UPSTREAM_MANIFEST;
    const packageJson = yield* dependingOn("@r_masseater/upstream-pkg");
    const findings = yield* findingsIn({
      ...upstreamWith(manifest),
      "package.json": packageJson,
      "src/local.ts": pipe(
        [
          "/** @hime5 upstream.status */",
          'export const LOCAL_STATUSES = ["pending", "done"] as const;',
          "/** @hime5 upstream.record */",
          "export interface LocalRecord {",
          "  readonly id: string;",
          "}",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/local.ts:2 owner-annotation",
      "src/local.ts:4 owner-annotation",
    ]);
  },
);

/** @hime5 hime5.test.upstream-owners.published-copy */
const acceptsThePublishedCopyOfTheSamePackage = Effect.gen(
  function* acceptsThePublishedCopyOfTheSamePackage() {
    const manifest = yield* UPSTREAM_MANIFEST;
    const packageJson = yield* stringifyUnknown({
      name: "@r_masseater/upstream-pkg",
      dependencies: { "@r_masseater/upstream-pkg": "1.0.0" },
    });
    const findings = yield* findingsIn({
      ...upstreamWith(manifest),
      "package.json": packageJson,
      "src/local.ts": pipe(
        [
          "/** @hime5 upstream.status */",
          'export const UPSTREAM_STATUSES = ["open", "closed"] as const;',
          "/** @hime5 upstream.record */",
          "export interface UpstreamRecord {",
          "  readonly status: (typeof UPSTREAM_STATUSES)[number];",
          "}",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([]);
  },
);

const projectOf = (include: string): Effect.Effect<string, Schema.SchemaError> =>
  stringifyUnknown({
    compilerOptions: { module: "preserve", moduleResolution: "bundler", noEmit: true, types: [] },
    include: [include],
  });

/** @hime5 hime5.test.upstream-owners.published-copy-of-bundled-workspace */
const acceptsThePublishedCopyOfABundledWorkspace = Effect.gen(
  function* acceptsThePublishedCopyOfABundledWorkspace() {
    const manifest = yield* UPSTREAM_MANIFEST;
    const packageJson = yield* dependingOn("@r_masseater/upstream-pkg");
    const publicPackage = yield* stringifyUnknown({ name: "@r_masseater/upstream-pkg" });
    const bundledPackage = yield* stringifyUnknown({ name: "bundled", private: true });
    const tsconfig = yield* projectOf("src");
    const findings = yield* findingsIn({
      ...upstreamWith(manifest),
      "package.json": packageJson,
      "libs/public/package.json": publicPackage,
      "libs/public/tsconfig.json": tsconfig,
      "libs/public/src/index.ts": 'export { UPSTREAM_STATUSES } from "../../bundled/src/status";\n',
      "libs/bundled/package.json": bundledPackage,
      "libs/bundled/tsconfig.json": tsconfig,
      "libs/bundled/src/status.ts": pipe(
        [
          "/** @hime5 upstream.status */",
          'export const UPSTREAM_STATUSES = ["open", "closed"] as const;',
          "",
        ],
        Arr.join("\n"),
      ),
      "src/main.ts": 'export type { UpstreamStatus } from "@r_masseater/upstream-pkg";\n',
    });

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 hime5.test.upstream-owners.stale-published-copy */
const ignoresOwnersOfAStalePublishedCopy = Effect.gen(
  function* ignoresOwnersOfAStalePublishedCopy() {
    const manifest = yield* UPSTREAM_MANIFEST;
    const packageJson = yield* stringifyUnknown({
      name: "@r_masseater/upstream-pkg",
      dependencies: { "@r_masseater/upstream-pkg": "1.0.0" },
    });
    const findings = yield* findingsIn({
      ...upstreamWith(manifest),
      "package.json": packageJson,
      "src/local.ts": pipe(
        [
          "/** @hime5 upstream.status-by-name */",
          'export const STATUS = { open: "open", closed: "closed", archived: "archived" } as const;',
          "export const UPSTREAM_STATUSES = [STATUS.open, STATUS.closed] as const;",
          "/** @hime5 upstream.record */",
          "export interface UpstreamRecord {",
          "  readonly status: (typeof UPSTREAM_STATUSES)[number];",
          "}",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 hime5.test.upstream-owners.value-and-literal */
const enforcesUpstreamDtsValueSetsAndOwnedLiterals = Effect.gen(
  function* enforcesUpstreamDtsValueSetsAndOwnedLiterals() {
    const manifest = yield* UPSTREAM_MANIFEST;
    const packageJson = yield* dependingOn("@r_masseater/upstream-pkg");
    const findings = yield* findingsIn({
      ...upstreamWith(manifest),
      "package.json": packageJson,
      "src/use.ts": pipe(
        [
          'import type { UpstreamStatus } from "@r_masseater/upstream-pkg";',
          'export type Restated = "open" | "closed";',
          'export const isOpen = (status: UpstreamStatus): boolean => status === "open";',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual(["src/use.ts:2 owner-value-set", "src/use.ts:3 owned-literal"]);
  },
);

const manifestOf = (name: string): Effect.Effect<string, Schema.SchemaError> =>
  stringifyUnknown({ name, version: "1.0.0", types: "index.d.ts" });

const paletteIn = Effect.fn(function* paletteIn(directory: string) {
  const palette = yield* manifestOf("palette");
  const colors = yield* manifestOf("palette-colors");
  return {
    [`${directory}/palette/package.json`]: palette,
    [`${directory}/palette/index.d.ts`]: 'export { COLORS } from "./colors/index";\n',
    [`${directory}/palette/colors/package.json`]: colors,
    [`${directory}/palette/colors/index.d.ts`]:
      '/** @hime5 palette.colors */\nexport declare const COLORS: readonly ["red", "green"];\n',
  };
});

/** @hime5 hime5.test.upstream-owners.painter */
const painter = Effect.gen(function* painter() {
  const manifest = yield* manifestOf("painter");
  const palette = yield* paletteIn("node_modules/painter/node_modules");
  return {
    ...palette,
    "node_modules/painter/package.json": manifest,
    "node_modules/painter/index.d.ts":
      'import type { COLORS } from "palette/colors"; export type Paint = typeof COLORS;\n',
  };
});

/** @hime5 hime5.test.upstream-owners.two-copies */
const twoCopies = Effect.gen(function* twoCopies() {
  const palette = yield* paletteIn("node_modules");
  const dependent = yield* painter;
  const packageJson = yield* dependingOn("palette", "painter");
  const tsconfig = yield* stringifyUnknown({
    compilerOptions: { module: "preserve", moduleResolution: "bundler", noEmit: true, types: [] },
    include: ["src"],
  });
  return {
    ...palette,
    ...dependent,
    "package.json": packageJson,
    "tsconfig.json": tsconfig,
    "src/main.ts": pipe(
      [
        'export type { COLORS } from "palette/colors";',
        'export type { COLORS as SAME } from "palette";',
        'export type { Paint } from "painter";',
        "/** @hime5 fixture.limit */",
        "export const LIMIT = 1;",
        "",
      ],
      Arr.join("\n"),
    ),
  };
});

/** @hime5 hime5.test.upstream-owners.reads-both-copies */
const readsBothCopiesOfAPackage = Effect.gen(function* readsBothCopiesOfAPackage() {
  const fixtures = yield* FixtureFiles;
  const files = yield* twoCopies;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const { concepts } = yield* readRepository(root);

  expect(
    pipe(
      concepts,
      Arr.filter((concept) => concept.upstream),
      Arr.map((concept) => concept.file),
    ),
  ).toStrictEqual([
    expect.stringContaining("node_modules/palette/colors/index.d.ts"),
    expect.stringContaining("node_modules/painter/node_modules/palette/colors/index.d.ts"),
  ]);
});

layer(fixtureLayer)("upstream .d.ts owners", (it) => {
  it.effect(
    "reads both copies of a package that importers reach at different paths",
    () => readsBothCopiesOfAPackage,
  );

  it.effect(
    "reports duplicate concept-id when downstream redefines an upstream .d.ts concept",
    () => reportsDuplicateConceptIdAgainstUpstreamDts,
  );

  it.effect(
    "accepts the published copy of the package that defines the concepts",
    () => acceptsThePublishedCopyOfTheSamePackage,
  );

  it.effect(
    "accepts the published copy of the package that bundles the workspace defining the concepts",
    () => acceptsThePublishedCopyOfABundledWorkspace,
  );

  it.effect(
    "ignores the owners of a published copy older than the package that defines them",
    () => ignoresOwnersOfAStalePublishedCopy,
  );

  it.effect(
    "enforces owner-value-set and owned-literal against upstream .d.ts owners",
    () => enforcesUpstreamDtsValueSetsAndOwnedLiterals,
  );
});

/** @hime5 hime5.test.owner-place.colors */
const COLORS_FILE = pipe(
  [
    "/** @hime5 app.colors */",
    'export const COLORS = ["red", "green"] as const;',
    "export type Color = (typeof COLORS)[number];",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.owner-place.use */
const USE_FILE = pipe(
  [
    'import { COLORS } from "./colors.ts";',
    'import type { Color } from "./colors.ts";',
    'export type Restated = "red" | "green";',
    'export const isRed = (color: Color): boolean => color === "red";',
    'export const extended = [...COLORS, "blue"] as const;',
    "/** @hime5 app.colors */",
    'export const OTHER = ["cyan", "pink"] as const;',
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.owner-place.names-where-the-owner-is */
const namesWhereTheOwnerIs = Effect.gen(function* namesWhereTheOwnerIs() {
  const problems = yield* problemsIn({ "src/colors.ts": COLORS_FILE, "src/use.ts": USE_FILE });
  const firstSentences = pipe(
    problems,
    Arr.filter((problem) => !isConceptTag(problem)),
    Arr.map(({ line, message }) => `${String(line)} ${Arr.headNonEmpty(Str.split(message, ". "))}`),
  );

  expect(firstSentences).toStrictEqual([
    '3 The values "green" | "red" are owned by app.colors (COLORS) at src/colors.ts:2',
    '4 "red" is a value of app.colors (COLORS) at src/colors.ts:2',
    '5 This set adds "blue" to app.colors (COLORS) at src/colors.ts:2',
    "7 The concept app.colors is already defined at src/colors.ts:2.",
  ]);
});

layer(fixtureLayer)("the place of an owner", (it) => {
  it.effect("is in every message that names an owner", () => namesWhereTheOwnerIs);
});
