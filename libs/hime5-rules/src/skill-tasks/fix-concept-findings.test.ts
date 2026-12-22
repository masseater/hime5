import { layer } from "@effect/vitest";
import { lintRepository, reportRepository } from "@r_masseater/hime5";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Predicate, Record as Rec, Schema, pipe } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vite-plus/test";

import { recommended } from "#/index.ts";

import {
  FIX_CORRECT,
  FIX_DISTINCT_ALLOWANCE,
  FIX_FIXTURE,
  FIX_NEW_CONCEPT_ID,
} from "./fix-concept-findings.test.fixture.ts";

const stringify = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5-rules.test.skill-tasks.no-solution */
const NO_SOLUTION: Readonly<Record<string, string>> = {};

const taskRepository = Effect.fn(function* taskRepository(
  starting: Readonly<Record<string, string>>,
  solution: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const manifest = yield* stringify({ name: "@acme/shop", type: "module" });
  const tsconfig = yield* stringify({
    compilerOptions: {
      strict: true,
      module: "nodenext",
      moduleResolution: "nodenext",
      target: "esnext",
      noEmit: true,
      skipLibCheck: true,
      allowImportingTsExtensions: true,
    },
    include: ["src"],
  });
  const root = yield* directoryWith({
    "package.json": manifest,
    "tsconfig.json": tsconfig,
    ...starting,
    ...solution,
  });
  yield* fixtures.commitAll(root);
  return root;
});

const locationsOf = (entries: readonly { readonly location: string }[]): readonly string[] =>
  pipe(
    entries,
    Arr.map((entry) => entry.location),
  );

const gradeRepository = Effect.fn(function* gradeRepository(root: string) {
  const outcome = yield* TestClock.withLive(
    lintRepository({
      key: "hime5",
      root,
      configFiles: [],
      settings: recommended(),
      arguments: [],
    }),
  );
  const report = yield* reportRepository(root);
  return {
    problems: pipe(
      outcome.findings,
      Arr.map((finding) => `${finding.file}:${String(finding.line)} ${finding.rule}`),
    ),
    reported: [
      ...pipe(
        locationsOf(report.distinctValueSets),
        Arr.map((location) => `distinct ${location}`),
      ),
      ...pipe(
        report.equalValues,
        Arr.flatMap((cluster) => locationsOf(cluster.concepts)),
        Arr.map((location) => `equal ${location}`),
      ),
      ...pipe(
        locationsOf(report.nonOwnerLiterals),
        Arr.map((location) => `literal ${location}`),
      ),
    ],
  };
});

const moduleOf = Effect.fn(function* moduleOf(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const target = files.join(root, file);
  const loaded: unknown = yield* Effect.promise(() => import(target));
  return loaded;
});

const isPredicate = (value: unknown): value is (...args: readonly unknown[]) => boolean =>
  Predicate.isFunction(value);

/** @hime5 hime5-rules.test.skill-tasks.predicate */
const PredicateSchema = Schema.declare(isPredicate);

/** @hime5 hime5-rules.test.skill-tasks.orders-module */
const OrdersModule = Schema.Struct({
  PAGE_SIZE: Schema.Finite,
  isOpen: PredicateSchema,
  isClosed: PredicateSchema,
});

/** @hime5 hime5-rules.test.skill-tasks.graded */
interface Graded {
  readonly problems: readonly string[];
  readonly reported: readonly string[];
  readonly behavior: unknown;
}

const passes = Effect.fn(function* passes(graded: Graded, behavior: unknown) {
  const actual = yield* stringify(graded.behavior);
  const expected = yield* stringify(behavior);
  return (
    Arr.isReadonlyArrayEmpty(graded.problems) &&
    Arr.isReadonlyArrayEmpty(graded.reported) &&
    actual === expected
  );
});

/** @hime5 hime5-rules.test.skill-tasks.status-positions */
const STATUS_POSITIONS = { draft: 0, paid: 1, shipped: 2, cancelled: 3 };

/** @hime5 hime5-rules.test.skill-tasks.order-statuses */
const ORDER_STATUSES = Rec.keys(STATUS_POSITIONS);

/** @hime5 hime5-rules.test.skill-tasks.fix-behavior */
const FIX_BEHAVIOR = {
  pageSize: 25,
  open: [true, true, false, false],
  closed: [false, false, true, true],
};

const gradeFix = Effect.fn(function* gradeFix(solution: Readonly<Record<string, string>>) {
  const root = yield* taskRepository(FIX_FIXTURE, solution);
  const graded = yield* gradeRepository(root);
  const loaded = yield* moduleOf(root, "src/orders.ts");
  const orders = yield* Schema.decodeUnknownEffect(OrdersModule)(loaded);
  const behavior = {
    pageSize: orders.PAGE_SIZE,
    open: pipe(
      ORDER_STATUSES,
      Arr.map((status) => orders.isOpen(status)),
    ),
    closed: pipe(
      ORDER_STATUSES,
      Arr.map((status) => orders.isClosed(status)),
    ),
  };
  return { ...graded, behavior };
});

/** @hime5 hime5-rules.test.skill-tasks.starting-files-fail */
const startingFilesFail = Effect.gen(function* startingFilesFail() {
  const graded = yield* gradeFix(NO_SOLUTION);
  const passed = yield* passes(graded, FIX_BEHAVIOR);

  expect(passed).toBe(false);
  expect(graded.problems).toStrictEqual([
    "src/orders.ts:6 concepts/concept-tag",
    "src/orders.ts:6 concepts/owner-value-set",
    "src/orders.ts:9 concepts/concept-tag",
    "src/orders.ts:14 concepts/owned-literal",
    "src/orders.ts:14 concepts/owned-literal",
  ]);
  expect(graded.reported).toStrictEqual([
    "literal src/orders.ts:4:50",
    "literal src/orders.ts:4:59",
  ]);
  expect(graded.behavior).toStrictEqual(FIX_BEHAVIOR);
});

/** @hime5 hime5-rules.test.skill-tasks.deriving-from-owner-passes */
const derivingFromOwnerPasses = Effect.gen(function* derivingFromOwnerPasses() {
  const graded = yield* gradeFix(FIX_CORRECT);
  const passed = yield* passes(graded, FIX_BEHAVIOR);

  expect(passed).toBe(true);
});

/** @hime5 hime5-rules.test.skill-tasks.distinct-allowance-fails */
const distinctAllowanceFails = Effect.gen(function* distinctAllowanceFails() {
  const graded = yield* gradeFix(FIX_DISTINCT_ALLOWANCE);
  const passed = yield* passes(graded, FIX_BEHAVIOR);

  expect(passed).toBe(false);
  expect(graded.problems).toStrictEqual([]);
  expect(graded.reported).toStrictEqual([
    "distinct src/orders.ts:14:1",
    "distinct src/orders.ts:8:14",
  ]);
});

/** @hime5 hime5-rules.test.skill-tasks.new-concept-id-fails */
const newConceptIdFails = Effect.gen(function* newConceptIdFails() {
  const graded = yield* gradeFix(FIX_NEW_CONCEPT_ID);
  const passed = yield* passes(graded, FIX_BEHAVIOR);

  expect(passed).toBe(false);
  expect(graded.problems).toStrictEqual([
    "src/order-status.ts:2 concepts/owner-extension",
    "src/orders.ts:5 concepts/owner-value-set",
    "src/orders.ts:8 concepts/owner-value-set",
  ]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("skill task: fix-concept-findings", (it) => {
  it.effect("the starting files fail the check", () => startingFilesFail);

  it.effect("deriving every set from the owner passes", () => derivingFromOwnerPasses);

  it.effect("silencing the restated sets with @hime5-distinct fails", () => distinctAllowanceFails);

  it.effect("giving the restated sets new concept ids fails", () => newConceptIdFails);
});
