import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { FixtureFiles, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Array as Arr, pipe } from "effect";
import { expect } from "vite-plus/test";

import { cacheContentsOf, cacheEntriesAfter, findingsAfterEdit } from "./findings.test.support.ts";

/** Joins source lines into one file text. */
const lines = (source: readonly string[]): string => pipe(source, Arr.join("\n"));

/**
 * Module that owns the order status values under a concept tag.
 * @hime5 hime5.test.cache.status-owner
 */
const STATUS_OWNER = lines([
  "/** @hime5 order.status */",
  'export const ORDER_STATUSES = ["draft", "published", "archived"] as const;',
  "export type OrderStatus = (typeof ORDER_STATUSES)[number];",
  "",
]);

/**
 * Module deriving its status subset from the owner's type, which hime5 accepts.
 * @hime5 hime5.test.cache.derived
 */
const DERIVED = lines([
  'import type { OrderStatus } from "./status.ts";',
  'export type Early = Extract<OrderStatus, "draft" | "published">;',
  "",
]);

/**
 * Module that writes the owned status values out again, which hime5 reports.
 * @hime5 hime5.test.cache.restated
 */
const RESTATED = lines(['export type Local = "draft" | "published";', ""]);

/**
 * Checks that a cached clean run still reports a problem introduced by a later edit.
 * @hime5 hime5.test.cache.reports-a-problem-added-after-a-clean-run
 */
const reportsAProblemAddedAfterACleanRun = Effect.gen(
  function* reportsAProblemAddedAfterACleanRun() {
    const findings = yield* findingsAfterEdit(
      { "src/status.ts": STATUS_OWNER, "src/use.ts": DERIVED },
      { "src/use.ts": RESTATED },
    );

    expect(findings).toStrictEqual([[], ["src/use.ts:1 owner-value-set"]]);
  },
);

/**
 * Checks that a cached problem disappears once the file is fixed.
 * @hime5 hime5.test.cache.drops-a-problem-fixed-after-the-first-run
 */
const dropsAProblemFixedAfterTheFirstRun = Effect.gen(
  function* dropsAProblemFixedAfterTheFirstRun() {
    const findings = yield* findingsAfterEdit(
      { "src/status.ts": STATUS_OWNER, "src/use.ts": RESTATED },
      { "src/use.ts": DERIVED },
    );

    expect(findings).toStrictEqual([["src/use.ts:1 owner-value-set"], []]);
  },
);

/** Installs a fake dependency at a version in the pnpm layout of the fixture repository. */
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

/**
 * Fixture files with the owning module and a module deriving from it.
 * @hime5 hime5.test.cache.sources
 */
const sources = { "src/status.ts": STATUS_OWNER, "src/use.ts": DERIVED };

/**
 * Checks that editing an unrelated root file leaves the cache entries unchanged.
 * @hime5 hime5.test.cache.keeps-the-entry-when-an-unrelated-root-file-changes
 */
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

/**
 * Checks that a change of installed dependency versions replaces the cache entry.
 * @hime5 hime5.test.cache.replaces-the-entry-when-the-installed-dependencies-change
 */
const replacesTheEntryWhenTheInstalledDependenciesChange = Effect.gen(
  function* replacesTheEntryWhenTheInstalledDependenciesChange() {
    const entries = yield* cacheEntriesAfter(sources, (root) =>
      installed("1.0.0")(root).pipe(Effect.andThen(installed("2.0.0")(root))),
    );

    expect(entries.after).toHaveLength(entries.before.length);
    expect(entries.after).not.toStrictEqual(entries.before);
  },
);

/**
 * Checks that two copies of a repository at different paths produce identical cache contents.
 * @hime5 hime5.test.cache.writes-the-same-entries-wherever-the-repository-is
 */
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
