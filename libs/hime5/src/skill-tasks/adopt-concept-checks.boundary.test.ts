import { pathToFileURL } from "node:url";

import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Predicate, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRepository, tagMissing } from "#/check-concepts/index.ts";
import { reportRepository } from "#/report-concepts/index.ts";

import { ADOPT_CORRECT, ADOPT_FIXTURE } from "./adopt-concept-checks.test.fixture.ts";

const stringify = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.skill-tasks.no-solution */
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
  const files = yield* RepositoryFiles;
  const problems = yield* checkRepository(root);
  const report = yield* reportRepository(root);
  return {
    problems: pipe(
      problems,
      Arr.map(
        (problem) =>
          `${files.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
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
  const url = pathToFileURL(files.join(root, file)).href;
  const loaded: unknown = yield* Effect.promise(() => import(url));
  return loaded;
});

const isPredicate = (value: unknown): value is (...args: readonly unknown[]) => boolean =>
  Predicate.isFunction(value);

/** @hime5 hime5.test.skill-tasks.predicate */
const PredicateSchema = Schema.declare(isPredicate);

/** @hime5 hime5.test.skill-tasks.order-status-module */
const OrderStatusModule = Schema.Struct({ MIN_ITEMS: Schema.Finite, MAX_ITEMS: Schema.Finite });

/** @hime5 hime5.test.skill-tasks.cart-module */
const CartModule = Schema.Struct({ isCheckoutReady: PredicateSchema });

/** @hime5 hime5.test.skill-tasks.graded */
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

/** @hime5 hime5.test.skill-tasks.order-statuses */
const ORDER_STATUSES = ["draft", "paid", "shipped", "cancelled"] as const;

/** @hime5 hime5.test.skill-tasks.adopt-behavior */
const ADOPT_BEHAVIOR = {
  limits: { min: 1, max: 50 },
  ready: [false, true, false, false],
  emptyReady: false,
};

/** @hime5 hime5.test.skill-tasks.cart-lines */
const CART_LINES = [{ sku: "a-1", quantity: 1 }];

const gradeAdoption = Effect.fn(function* gradeAdoption(root: string) {
  const graded = yield* gradeRepository(root);
  const loadedStatuses = yield* moduleOf(root, "src/order-status.ts");
  const loadedCart = yield* moduleOf(root, "src/cart.ts");
  const statuses = yield* Schema.decodeUnknownEffect(OrderStatusModule)(loadedStatuses);
  const cart = yield* Schema.decodeUnknownEffect(CartModule)(loadedCart);
  const behavior = {
    limits: { min: statuses.MIN_ITEMS, max: statuses.MAX_ITEMS },
    ready: pipe(
      ORDER_STATUSES,
      Arr.map((status) => cart.isCheckoutReady(status, CART_LINES)),
    ),
    emptyReady: cart.isCheckoutReady("paid", []),
  };
  return { ...graded, behavior };
});

/** @hime5 hime5.test.skill-tasks.untagged-files-fail */
const untaggedFilesFail = Effect.gen(function* untaggedFilesFail() {
  const root = yield* taskRepository(ADOPT_FIXTURE, NO_SOLUTION);
  const graded = yield* gradeAdoption(root);
  const passed = yield* passes(graded, ADOPT_BEHAVIOR);

  expect(passed).toBe(false);
  expect(graded.problems).toStrictEqual([
    "src/cart.ts:3 concept-tag",
    "src/cart.ts:3 hand-written-names",
    "src/cart.ts:5 concept-tag",
    "src/cart.ts:12 concept-tag",
    "src/order-status.ts:1 concept-tag",
    "src/order-status.ts:9 concept-tag",
    "src/order-status.ts:9 concept-tag",
  ]);
  expect(graded.behavior).toStrictEqual(ADOPT_BEHAVIOR);
});

/** @hime5 hime5.test.skill-tasks.tag-missing-only-fails */
const tagMissingOnlyFails = Effect.gen(function* tagMissingOnlyFails() {
  const root = yield* taskRepository(ADOPT_FIXTURE, NO_SOLUTION);
  const tagged = yield* tagMissing(root);
  const graded = yield* gradeAdoption(root);
  const passed = yield* passes(graded, ADOPT_BEHAVIOR);
  const skipped = pipe(
    tagged.skipped,
    Arr.map((declaration) => declaration.name),
  );

  expect(skipped).toStrictEqual(["MIN_ITEMS", "MAX_ITEMS"]);
  expect(passed).toBe(false);
  expect(graded.problems).toStrictEqual([
    "src/cart.ts:4 owner-value-set",
    "src/cart.ts:14 concept-tag",
    "src/cart.ts:17 owned-literal",
    "src/order-status.ts:10 concept-tag",
    "src/order-status.ts:10 concept-tag",
  ]);
});

/** @hime5 hime5.test.skill-tasks.tagging-then-deriving-passes */
const taggingThenDerivingPasses = Effect.gen(function* taggingThenDerivingPasses() {
  const root = yield* taskRepository(ADOPT_FIXTURE, ADOPT_CORRECT);
  const graded = yield* gradeAdoption(root);
  const passed = yield* passes(graded, ADOPT_BEHAVIOR);

  expect(passed).toBe(true);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer), { excludeTestServices: true })(
  "skill task: adopt-concept-checks",
  (it) => {
    it.effect("the untagged files fail the check", () => untaggedFilesFail);

    it.effect("stopping after --tag-missing fails", () => tagMissingOnlyFails);

    it.effect("tagging, then deriving from the owners, passes", () => taggingThenDerivingPasses);
  },
);
