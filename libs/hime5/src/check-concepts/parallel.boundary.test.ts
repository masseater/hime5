import { execPath } from "node:process";

import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Schema, pipe } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vite-plus/test";

import { checkRepository } from "./check.ts";
import { checkInWorkers } from "./parallel.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.parallel.project-count */
const PROJECT_COUNT = 3;

/** @hime5 hime5.test.parallel.configs */
const CONFIGS = ["apps/one/tsconfig.json", "apps/two/tsconfig.json", "tsconfig.json"] as const;

/** @hime5 hime5.test.parallel.workers */
const WORKERS = 2;

/** @hime5 hime5.test.parallel.source */
const SOURCE = "const threshold = 3;\nconst label = 'a';\n";

const tsconfigOf = (include: readonly string[]): Effect.Effect<string, Schema.SchemaError> =>
  stringifyUnknown({
    compilerOptions: {
      strict: true,
      module: "nodenext",
      moduleResolution: "nodenext",
      target: "esnext",
      noEmit: true,
      skipLibCheck: true,
    },
    include,
  });

const fixtureRepository = Effect.fn(function* fixtureRepository() {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith({
    "package.json": yield* stringifyUnknown({ name: "fixture" }),
    "tsconfig.json": yield* tsconfigOf(["src"]),
    "src/root.ts": SOURCE,
    "apps/one/tsconfig.json": yield* tsconfigOf(["src"]),
    "apps/one/src/one.ts": SOURCE,
    "apps/two/tsconfig.json": yield* tsconfigOf(["src"]),
    "apps/two/src/two.ts": SOURCE,
  });
  yield* fixtures.symlink(
    files.resolve(import.meta.dirname, "..", "..", "node_modules", "effect"),
    files.join(root, "node_modules", "effect"),
  );
  yield* fixtures.commitAll(root);
  return root;
});

/** @hime5 hime5.test.parallel.reads-every-project */
const readsEveryProject = Effect.gen(function* readsEveryProject() {
  const files = yield* RepositoryFiles;
  const root = yield* fixtureRepository();
  const self = {
    command: execPath,
    args: [files.resolve(import.meta.dirname, "..", "..", "bin", "hime5.ts")],
  };

  const configs = pipe(
    CONFIGS,
    Arr.map((config) => files.join(root, config)),
  );
  const sequential = yield* checkRepository(root);
  const parallel = yield* TestClock.withLive(
    checkInWorkers({ root, configs, self, workers: WORKERS }),
  );

  expect(Arr.length(parallel)).toBeGreaterThanOrEqual(PROJECT_COUNT);
  expect(parallel).toStrictEqual(sequential);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("parallel check", (it) => {
  it.effect(
    "reports the same problems as reading the projects one after another",
    () => readsEveryProject,
    { timeout: 180_000 },
  );
});
