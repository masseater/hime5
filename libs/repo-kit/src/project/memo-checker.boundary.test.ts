import { layer } from "@effect/vitest";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { isIdentifier } from "#/compiler.ts";
import type { API, Node, Type } from "#/compiler.ts";
import { RepositoryFiles } from "#/repository-files.ts";
import { directoryWith, fixtureLayer } from "#/repository-fixtures.ts";
import { descendantsOf } from "#/syntax.ts";

import { prefetchOf } from "./memo-checker.ts";
import { openWorkspace, withProject } from "./project.ts";
import type { Project } from "./project.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 repo-kit.test.memo-checker.source */
const SOURCE = 'const names = ["a", "b"] as const;\nexport const first = names[0];\n';

/** @hime5 repo-kit.test.memo-checker.none */
const NONE = 0;

/** @hime5 repo-kit.test.memo-checker.one */
const ONE = 1;

const idOf = (type: Type | undefined): Option.Option<number> =>
  pipe(
    Option.fromUndefinedOr(type),
    Option.map((found) => found.id),
  );

const identifiersOf = (project: Project): readonly Node[] =>
  pipe(
    project.sourceFiles,
    Arr.flatMap((file) => descendantsOf(file)),
    Arr.filter(isIdentifier),
  );

const requestCountOf = (api: API): number => api.getTimingInfo().totals.requestCount;

const requestsDuring = (api: API, work: () => unknown): number => {
  const before = requestCountOf(api);
  const readCost = requestCountOf(api) - before;
  const started = requestCountOf(api);
  work();
  return requestCountOf(api) - started - readCost;
};

const fixtureConfig = Effect.fn(function* fixtureConfig() {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith({
    "package.json": yield* stringifyUnknown({ name: "fixture" }),
    "tsconfig.json": yield* stringifyUnknown({
      compilerOptions: { strict: true, module: "nodenext", target: "esnext", noEmit: true },
      include: ["src"],
    }),
    "src/main.ts": SOURCE,
  });
  return { root, config: files.join(root, "tsconfig.json") };
});

/** @hime5 repo-kit.test.memo-checker.answers-repeats-from-memory */
const answersRepeatsFromMemory = Effect.gen(function* answersRepeatsFromMemory() {
  const { root, config } = yield* fixtureConfig();
  const workspace = yield* openWorkspace(root);
  const { api } = workspace.compiler;

  const outcome = yield* withProject(workspace)(config)((project) =>
    Effect.sync(() => {
      const node = pipe(identifiersOf(project), Arr.head, Option.getOrThrow);
      const first = requestsDuring(api, () => project.checker.getTypeAtLocation(node));
      const repeated = requestsDuring(api, () => project.checker.getTypeAtLocation(node));
      const raw = project.program.getProject().checker.getTypeAtLocation(node);
      return {
        first,
        repeated,
        memoized: idOf(project.checker.getTypeAtLocation(node)),
        raw: idOf(raw),
      };
    }),
  ).pipe(Effect.map(Option.getOrThrow));

  expect(outcome.first).toBeGreaterThan(NONE);
  expect(outcome.repeated).toBe(NONE);
  expect(outcome.memoized).toStrictEqual(outcome.raw);
}).pipe(Effect.scoped);

/** @hime5 repo-kit.test.memo-checker.prefetches-in-one-request */
const prefetchesInOneRequest = Effect.gen(function* prefetchesInOneRequest() {
  const { root, config } = yield* fixtureConfig();
  const workspace = yield* openWorkspace(root);
  const { api } = workspace.compiler;

  const outcome = yield* withProject(workspace)(config)((project) =>
    Effect.sync(() => {
      const nodes = identifiersOf(project);
      const prefetched = requestsDuring(api, () => {
        prefetchOf(project.checker).typesAt(nodes);
      });
      const afterwards = requestsDuring(api, () => {
        for (const node of nodes) {
          project.checker.getTypeAtLocation(node);
        }
      });
      return { nodes: nodes.length, prefetched, afterwards };
    }),
  ).pipe(Effect.map(Option.getOrThrow));

  expect(outcome.nodes).toBeGreaterThan(ONE);
  expect(outcome.prefetched).toBeLessThanOrEqual(ONE);
  expect(outcome.afterwards).toBe(NONE);
}).pipe(Effect.scoped);

layer(fixtureLayer)("memoized checker", (it) => {
  it.effect("answers a repeated query without asking tsrs again", () => answersRepeatsFromMemory);

  it.effect("fetches the types of many nodes in one request", () => prefetchesInOneRequest);
});
