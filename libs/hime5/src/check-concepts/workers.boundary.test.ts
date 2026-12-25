import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Fiber, FileSystem, Layer, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import type { Problem } from "#/repo-kit/index.ts";

import { checkRepository, repositoryProblemsAt } from "./index.ts";
import type { computedInProcess } from "./record.ts";
import { computedInWorkers } from "./workers.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.workers.project-count */
const PROJECT_COUNT = 3;

/** @hime5 hime5.test.workers.configs */
const CONFIGS = ["apps/one/tsconfig.json", "apps/two/tsconfig.json", "tsconfig.json"] as const;

/** @hime5 hime5.test.workers.workers */
const WORKERS = 2;

/** @hime5 hime5.test.workers.source */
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

/** @hime5 hime5.test.workers.edited-source */
const EDITED_SOURCE = "const threshold = 3;\n";

/** @hime5 hime5.test.workers.head-start */
const HEAD_START = "300 millis";

const configsIn = Effect.fn(function* configsIn(root: string) {
  const files = yield* RepositoryFiles;
  return pipe(
    CONFIGS,
    Arr.map((config) => files.join(root, config)),
  );
});

type Computed = Effect.Success<ReturnType<typeof computedInProcess>>;

const problemsOf = (
  root: string,
  computed: Readonly<Pick<Computed, "values">>,
): Effect.Effect<readonly Problem[], never, RepositoryFiles> => {
  const facts = pipe(
    Arr.fromIterable(computed.values()),
    Arr.map(({ result }) => result),
  );
  return repositoryProblemsAt(root, facts);
};

/** @hime5 hime5.test.workers.reads-every-project */
const readsEveryProject = Effect.gen(function* readsEveryProject() {
  const root = yield* fixtureRepository();
  const configs = yield* configsIn(root);
  const sequential = yield* checkRepository(root);
  const computed = yield* computedInWorkers({ root, configs, workers: WORKERS });
  const parallel = yield* problemsOf(root, computed);

  expect(Arr.length(parallel)).toBeGreaterThanOrEqual(PROJECT_COUNT);
  expect(parallel).toStrictEqual(sequential);
});

const runsAroundEdit = Effect.fn(function* runsAroundEdit(root: string) {
  const files = yield* RepositoryFiles;
  const fixtures = yield* FixtureFiles;
  const configs = yield* configsIn(root);
  const run = computedInWorkers({ root, configs, workers: WORKERS });
  const earlier = yield* Effect.forkChild(run);
  yield* Effect.sleep(HEAD_START);
  yield* fixtures.writeFile(files.join(root, "src/root.ts"), EDITED_SOURCE);
  const later = yield* run;
  return { earlier: yield* Fiber.join(earlier), later };
});

/** @hime5 hime5.test.workers.keeps-runs-apart */
const keepsRunsApart = Effect.gen(function* keepsRunsApart() {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* RepositoryFiles;
  const root = yield* fixtureRepository();
  const { earlier, later } = yield* runsAroundEdit(root);
  const expected = yield* checkRepository(root);
  const found = yield* problemsOf(root, later);
  const left = yield* fs.readDirectory(files.join(root, "node_modules/.cache/hime5"));

  expect(earlier.size).toBe(PROJECT_COUNT);
  expect(found).toStrictEqual(expected);
  expect(left).toStrictEqual([]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer), { excludeTestServices: true })(
  "worker processes",
  (it) => {
    it.effect(
      "report the same problems as reading the projects one after another",
      () => readsEveryProject,
      { timeout: 180_000 },
    );

    it.effect(
      "of two runs at the same time keep their answers apart and leave no file",
      () => keepsRunsApart,
      { timeout: 180_000 },
    );
  },
);
