import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { cachedResults } from "@r_masseater/repo-kit/results";
import { Array as Arr, Effect, Ref, Schema, String as Str, pipe } from "effect";
import type { Cause, Scope } from "effect";
import { expect } from "vite-plus/test";

import { projectFactsAt } from "./check.ts";
import { openConceptWorkspace } from "./concept-tags.ts";
import type { ProjectFacts } from "./facts.ts";
import { computedInProcess, factsStoreOf } from "./incremental.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.incremental.lockfile */
const LOCKFILE = "pnpm-lock.yaml";

/** @hime5 hime5.test.incremental.settle-time */
const SETTLE_TIME = "20 millis";

/** @hime5 hime5.test.incremental.configs */
const CONFIGS = [
  "projects/app/tsconfig.json",
  "projects/leaf/tsconfig.json",
  "projects/shared/tsconfig.json",
] as const;

/** @hime5 hime5.test.incremental.extended-config */
const EXTENDED_CONFIG = { extends: "../../tsconfig.base.json", include: ["src"] } as const;

/** @hime5 hime5.test.incremental.shared-source */
const SHARED_SOURCE = `/** @hime5 shared.index.colors */
export const COLORS = ["red", "blue"] as const;

/** @hime5 shared.index.color */
export type Color = (typeof COLORS)[number];
`;

/** @hime5 hime5.test.incremental.app-source */
const APP_SOURCE = `import type { Color } from "shared";

/** @hime5 app.main.picked */
export const picked: Color = "red";

/** @hime5 app.main.label */
export const label: string = "blue";
`;

/** @hime5 hime5.test.incremental.leaf-source */
const LEAF_SOURCE = `/** @hime5 leaf.leaf.modes */
export const MODES = ["on", "off"] as const;
`;

/** @hime5 hime5.test.incremental.compared-run */
interface ComparedRun {
  readonly incremental: readonly string[];
  readonly full: readonly string[];
  readonly computed: readonly string[];
}

/** @hime5 hime5.test.incremental.change */
type Change = (
  root: string,
) => Effect.Effect<void, Schema.SchemaError, FixtureFiles | RepositoryFiles>;

/** @hime5 hime5.test.incremental.change-case */
interface ChangeCase {
  readonly name: string;
  readonly change: Change;
  readonly salt: readonly string[];
  readonly computed: readonly string[];
}

const fixtureFiles = Effect.fn(function* fixtureFiles() {
  const config = yield* stringifyUnknown(EXTENDED_CONFIG);
  return {
    [LOCKFILE]: "lockfileVersion: '9.0'\n",
    ".gitignore": "node_modules\n",
    "node_modules/.modules.yaml": "layoutVersion: 5\n",
    "package.json": yield* stringifyUnknown({ name: "root", private: true }),
    "pnpm-workspace.yaml": "packages:\n  - projects/*\n",
    "tsconfig.base.json": yield* stringifyUnknown({
      compilerOptions: { strict: true, module: "nodenext", target: "esnext", noEmit: true },
    }),
    "projects/shared/package.json": yield* stringifyUnknown({
      name: "shared",
      type: "module",
      exports: { ".": "./src/index.ts" },
    }),
    "projects/shared/tsconfig.json": config,
    "projects/shared/src/index.ts": SHARED_SOURCE,
    "projects/app/package.json": yield* stringifyUnknown({
      name: "app",
      type: "module",
      dependencies: { shared: "1.0.0" },
    }),
    "projects/app/tsconfig.json": config,
    "projects/app/src/main.ts": APP_SOURCE,
    "projects/leaf/package.json": yield* stringifyUnknown({ name: "leaf", type: "module" }),
    "projects/leaf/tsconfig.json": config,
    "projects/leaf/src/leaf.ts": LEAF_SOURCE,
    "projects/leaf/src/extra.ts": "export const extra = 2;\n",
  };
});

const fixtureRepository = Effect.fn(function* fixtureRepository() {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const contents = yield* fixtureFiles();
  const root = yield* gitRepositoryWith(contents);
  yield* fixtures.symlink(
    files.join(root, "projects/shared"),
    files.join(root, "projects/app/node_modules/shared"),
  );
  return root;
});

const configsIn = (root: string): Effect.Effect<readonly string[], never, RepositoryFiles> =>
  Effect.gen(function* configs() {
    const files = yield* RepositoryFiles;
    return pipe(
      CONFIGS,
      Arr.map((config) => files.join(root, config)),
    );
  });

const encoded = (
  root: string,
  facts: readonly ProjectFacts[],
): Effect.Effect<readonly string[], Schema.SchemaError, RepositoryFiles> =>
  Effect.gen(function* encode() {
    const { codec } = yield* factsStoreOf(root);
    return yield* Effect.forEach(facts, (each) => Schema.encodeEffect(codec)(each), {
      concurrency: 1,
    });
  });

const cachedRun = Effect.fn(function* cachedRun(root: string, salt: readonly string[]) {
  const files = yield* RepositoryFiles;
  const configs = yield* configsIn(root);
  const implemented = yield* factsStoreOf(root);
  const store = { ...implemented, salt: [...implemented.salt, ...salt] };
  const computed = yield* Ref.make<readonly string[]>([]);
  const facts = yield* cachedResults(store)(configs, (missing) =>
    Ref.set(computed, missing).pipe(Effect.andThen(computedInProcess(root, missing))),
  );
  const units = yield* Ref.get(computed);
  const relative = pipe(
    units,
    Arr.map((unit) => files.relative(root, unit)),
  );
  const encodedFacts = yield* encoded(root, facts);
  return { facts: encodedFacts, computed: Arr.sort(relative, Str.Order) };
});

const fullRun = Effect.fn(function* fullRun(root: string) {
  const workspace = yield* openConceptWorkspace(root);
  const configs = yield* configsIn(root);
  const facts = yield* Effect.forEach(configs, projectFactsAt(workspace, []), {
    concurrency: 1,
  });
  return yield* encoded(root, facts);
}, Effect.scoped);

const rewritten =
  (name: string, text: string): Change =>
  (root) =>
    Effect.gen(function* rewrite() {
      const fixtures = yield* FixtureFiles;
      const files = yield* RepositoryFiles;
      yield* fixtures.writeFile(files.join(root, name), text);
    });

const rewrittenJson =
  (name: string, value: unknown): Change =>
  (root) =>
    stringifyUnknown(value).pipe(Effect.flatMap((text) => rewritten(name, text)(root)));

const removed =
  (name: string): Change =>
  (root) =>
    Effect.gen(function* remove() {
      const files = yield* RepositoryFiles;
      yield* files.removeFile(files.join(root, name));
    });

const unchanged = (): Effect.Effect<void> => Effect.void;

const runAfter = Effect.fn(function* runAfter({ change, salt }: ChangeCase) {
  const root = yield* fixtureRepository();
  yield* Effect.sleep(SETTLE_TIME);
  yield* cachedRun(root, []);
  yield* change(root);
  yield* Effect.sleep(SETTLE_TIME);
  const incremental = yield* cachedRun(root, salt);
  const full = yield* fullRun(root);
  const run: ComparedRun = { incremental: incremental.facts, full, computed: incremental.computed };
  return run;
});

const EVERYTHING = Arr.sort(CONFIGS, Str.Order);

/** @hime5 hime5.test.incremental.shared-readers */
const SHARED_READERS = ["projects/app/tsconfig.json", "projects/shared/tsconfig.json"] as const;

/** @hime5 hime5.test.incremental.leaf-only */
const LEAF_ONLY = ["projects/leaf/tsconfig.json"] as const;

/** @hime5 hime5.test.incremental.cases */
const CASES: readonly ChangeCase[] = [
  {
    name: "(a) reads no project again when nothing changed",
    change: unchanged,
    salt: [],
    computed: [],
  },
  {
    name: "(b) reads again only the project that holds an edited file",
    change: rewritten("projects/leaf/src/leaf.ts", "export const MODES = ['on'] as const;\n"),
    salt: [],
    computed: LEAF_ONLY,
  },
  {
    name: "(c) reads again every project whose program holds an edited file of another workspace",
    change: rewritten("projects/shared/src/index.ts", 'export const COLORS = ["red"] as const;\n'),
    salt: [],
    computed: SHARED_READERS,
  },
  {
    name: "(d) reads again only the project whose include gains an added file",
    change: rewritten("projects/leaf/src/added.ts", "export const added = 4;\n"),
    salt: [],
    computed: LEAF_ONLY,
  },
  {
    name: "(d) reads no project again after a file that no tsconfig includes was added",
    change: rewritten("projects/leaf/notes.md", "# Notes\n"),
    salt: [],
    computed: [],
  },
  {
    name: "(e) reads again the project that held a removed file",
    change: removed("projects/leaf/src/extra.ts"),
    salt: [],
    computed: LEAF_ONLY,
  },
  {
    name: "(f) reads again every project that extends an edited tsconfig",
    change: rewrittenJson("tsconfig.base.json", {
      compilerOptions: { strict: false, module: "nodenext", noEmit: true },
    }),
    salt: [],
    computed: EVERYTHING,
  },
  {
    name: "(g) reads again every project that reads an edited package.json",
    change: rewrittenJson("projects/shared/package.json", {
      name: "shared",
      type: "module",
      exports: { ".": "./src/index.ts" },
      version: "2.0.0",
    }),
    salt: [],
    computed: SHARED_READERS,
  },
  {
    name: "(h) reads every project again after the lockfile changed",
    change: rewritten(LOCKFILE, "lockfileVersion: '9.1'\n"),
    salt: [],
    computed: EVERYTHING,
  },
  {
    name: "(i) reads every project again after the implementation changed",
    change: unchanged,
    salt: ["changed"],
    computed: EVERYTHING,
  },
];

const checkedCase = (
  each: ChangeCase,
): Effect.Effect<
  void,
  Cause.NoSuchElementError | Schema.SchemaError,
  FixtureFiles | RepositoryFiles | Scope.Scope
> =>
  Effect.gen(function* checkCase() {
    const run = yield* runAfter(each);

    expect(run.incremental).toStrictEqual(run.full);
    expect(run.computed).toStrictEqual(each.computed);
  });

layer(fixtureLayer, { excludeTestServices: true })("incremental facts", (it) => {
  for (const each of CASES) {
    it.effect(each.name, () => checkedCase(each), { timeout: 120_000 });
  }
});
