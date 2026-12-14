import { layer } from "@effect/vitest";
import { withSqliteStore } from "@r_masseater/node-repo/sqlite-store";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, Order, Record as Rec, Schema, pipe } from "effect";
import { KeyValueStore } from "effect/persistence";
import { expect } from "vite-plus/test";

import { checkRepository } from "./check.ts";
import { CONCEPT_TAG_RULE } from "./concept-tags.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.cache.default-files */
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

const fixtureRepository = Effect.fn("fixtureRepository")(function* fixtureRepository(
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

const isConceptTag = (problem: Problem): boolean => problem.rule === CONCEPT_TAG_RULE;

const findingsAfterEdit = Effect.fn("findingsAfterEdit")(function* findingsAfterEdit(
  files: Readonly<Record<string, string>>,
  edits: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const describe = (problems: readonly Problem[]): readonly string[] =>
    pipe(
      problems,
      Arr.filter((problem) => !isConceptTag(problem)),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    );
  const before = yield* checkRepository(root);
  yield* Effect.forEach(
    Rec.toEntries(edits),
    ([file, source]) => fixtures.writeFile(repositoryFiles.join(root, file), source),
    { concurrency: 1 },
  );
  const after = yield* checkRepository(root);
  const pair: readonly [readonly string[], readonly string[]] = [describe(before), describe(after)];
  return pair;
});

/** @hime5 hime5.test.cache.change */
type Change = (root: string) => Effect.Effect<void, never, FixtureFiles | RepositoryFiles>;

const inStoreOf = (root: string): ReturnType<typeof withSqliteStore> =>
  withSqliteStore({ file: `${root}/node_modules/.cache/hime5/concepts/analyses.db` });

const cacheEntries = Effect.fn("cacheEntries")(function* cacheEntries(root: string) {
  yield* checkRepository(root);
  return yield* KeyValueStore.KeyValueStore.pipe(
    Effect.flatMap((store) => store.keys),
    inStoreOf(root),
    Effect.orDie,
  );
});

const cacheContentsOf = Effect.fn("cacheContentsOf")(function* cacheContentsOf(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const names = yield* cacheEntries(root);
  return yield* KeyValueStore.KeyValueStore.pipe(
    Effect.flatMap((store) =>
      Effect.forEach(
        Arr.sort(names, Order.String),
        (name) =>
          store.get(name).pipe(Effect.map((text) => [name, Option.fromUndefinedOr(text)] as const)),
        { concurrency: 1 },
      ),
    ),
    inStoreOf(root),
    Effect.orDie,
  );
});

const cacheEntriesAfter = Effect.fn("cacheEntriesAfter")(function* cacheEntriesAfter(
  files: Readonly<Record<string, string>>,
  change: Change,
) {
  const fixtures = yield* FixtureFiles;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const before = yield* cacheEntries(root);
  yield* change(root);
  const after = yield* cacheEntries(root);
  return { before, after };
});

const lines = (source: readonly string[]): string => pipe(source, Arr.join("\n"));

/** @hime5 hime5.test.cache.status-owner */
const STATUS_OWNER = lines([
  "/** @hime5 order.status */",
  'export const ORDER_STATUSES = ["draft", "published", "archived"] as const;',
  "export type OrderStatus = (typeof ORDER_STATUSES)[number];",
  "",
]);

/** @hime5 hime5.test.cache.derived */
const DERIVED = lines([
  'import type { OrderStatus } from "./status.ts";',
  'export type Early = Extract<OrderStatus, "draft" | "published">;',
  "",
]);

/** @hime5 hime5.test.cache.restated */
const RESTATED = lines(['export type Local = "draft" | "published";', ""]);

/** @hime5 hime5.test.cache.reports-a-problem-added-after-a-clean-run */
const reportsAProblemAddedAfterACleanRun = Effect.gen(
  function* reportsAProblemAddedAfterACleanRun() {
    const findings = yield* findingsAfterEdit(
      { "src/status.ts": STATUS_OWNER, "src/use.ts": DERIVED },
      { "src/use.ts": RESTATED },
    );

    expect(findings).toStrictEqual([[], ["src/use.ts:1 owner-value-set"]]);
  },
);

/** @hime5 hime5.test.cache.drops-a-problem-fixed-after-the-first-run */
const dropsAProblemFixedAfterTheFirstRun = Effect.gen(
  function* dropsAProblemFixedAfterTheFirstRun() {
    const findings = yield* findingsAfterEdit(
      { "src/status.ts": STATUS_OWNER, "src/use.ts": RESTATED },
      { "src/use.ts": DERIVED },
    );

    expect(findings).toStrictEqual([["src/use.ts:1 owner-value-set"], []]);
  },
);

const installed =
  (version: string) =>
  (root: string): Effect.Effect<void, never, FixtureFiles | RepositoryFiles> =>
    Effect.gen(function* installVersion() {
      const fixtures = yield* FixtureFiles;
      const files = yield* RepositoryFiles;
      const target = files.join(
        root,
        "node_modules",
        ".pnpm",
        `dep@${version}`,
        "node_modules",
        "dep",
      );
      yield* fixtures.writeFile(files.join(target, "package.json"), '{"name":"dep"}');
      yield* files.removeFile(files.join(root, "node_modules", "dep"));
      yield* fixtures.symlink(target, files.join(root, "node_modules", "dep"));
    });

/** @hime5 hime5.test.cache.sources */
const sources = { "src/status.ts": STATUS_OWNER, "src/use.ts": DERIVED };

/** @hime5 hime5.test.cache.keeps-the-entry-when-an-unrelated-root-file-changes */
const keepsTheEntryWhenAnUnrelatedRootFileChanges = Effect.gen(
  function* keepsTheEntryWhenAnUnrelatedRootFileChanges() {
    const entries = yield* cacheEntriesAfter(sources, (root) =>
      Effect.gen(function* editReadme() {
        const fixtures = yield* FixtureFiles;
        const files = yield* RepositoryFiles;
        yield* fixtures.writeFile(files.join(root, "README.md"), "changed");
      }),
    );

    expect(entries.after).toStrictEqual(entries.before);
  },
);

/** @hime5 hime5.test.cache.replaces-the-entry-when-the-installed-dependencies-change */
const replacesTheEntryWhenTheInstalledDependenciesChange = Effect.gen(
  function* replacesTheEntryWhenTheInstalledDependenciesChange() {
    const entries = yield* cacheEntriesAfter(sources, (root) =>
      installed("1.0.0")(root).pipe(Effect.andThen(installed("2.0.0")(root))),
    );

    expect(entries.after).toHaveLength(entries.before.length);
    expect(entries.after).not.toStrictEqual(entries.before);
  },
);

/** @hime5 hime5.test.cache.writes-the-same-entries-wherever-the-repository-is */
const writesTheSameEntriesWhereverTheRepositoryIs = Effect.gen(
  function* writesTheSameEntriesWhereverTheRepositoryIs() {
    const first = yield* cacheContentsOf(sources);
    const second = yield* cacheContentsOf(sources);

    expect(first).not.toStrictEqual([]);
    expect(second).toStrictEqual(first);
  },
);

layer(fixtureLayer)("value-owners cache", (it) => {
  it.effect(
    "writes the same entries wherever the repository is",
    () => writesTheSameEntriesWhereverTheRepositoryIs,
  );

  it.effect("reports a problem added after a clean run", () => reportsAProblemAddedAfterACleanRun);

  it.effect("drops a problem fixed after the first run", () => dropsAProblemFixedAfterTheFirstRun);

  it.effect(
    "keeps the entry when an unrelated root file changes",
    () => keepsTheEntryWhenAnUnrelatedRootFileChanges,
  );

  it.effect(
    "replaces the entry when the installed dependencies change",
    () => replacesTheEntryWhenTheInstalledDependenciesChange,
  );
});
