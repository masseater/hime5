import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { checkTool } from "@r_masseater/vpa/run";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, String as Str, pipe } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";

import { definePlugin, defineRule, hime5, nativePlugin } from "./hime5.ts";
import { linter } from "./linter.ts";

type Hime5Settings = (typeof linter)["settings"]["Type"];

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 hime5.test.boundary.fixture-services */
type FixtureServices = ToolServices | Scope.Scope;

/** @hime5 hime5.test.boundary.files */
const FILES = {
  "package.json": '{ "name": "@acme/shop", "type": "module" }\n',
  "tsconfig.json":
    '{ "compilerOptions": { "strict": true, "module": "nodenext", "moduleResolution": "nodenext", "target": "esnext", "noEmit": true, "allowImportingTsExtensions": true }, "include": ["src"] }\n',
  "src/status.ts": `/** @hime5 shop.status.order-status */
export const ORDER_STATUS = ["draft", "paid"] as const;

export const UNTAGGED = 1;
`,
  "src/skipped.ts": "export const SKIPPED = 2;\n",
};

/** @hime5 hime5.test.boundary.native-plugin */
const NATIVE = new URL("../test-plugin/Cargo.toml", import.meta.url).href;

/** @hime5 hime5.test.boundary.native-timeout */
const NATIVE_TIMEOUT = 600_000;

/** @hime5 hime5.test.boundary.plugin */
const local = definePlugin({
  rules: {
    "concept-tag": defineRule({
      meta: { description: "Reports every concept-tag problem" },
      check: ({ problems }) =>
        pipe(
          problems,
          Arr.filter(({ rule }) => rule === "concept-tag"),
        ),
    }),
    "owner-count": defineRule({
      meta: { description: "Reports the number of owners" },
      check: ({ owners }) =>
        pipe(
          owners,
          Arr.map(({ file, line, column, id }) => ({
            rule: "owner-count",
            file,
            line,
            column,
            message: id,
          })),
        ),
    }),
  },
});

const repository = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "hime5-" }).pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, content]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, content)));
      },
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

const checked = (
  root: string,
  settings: Hime5Settings,
  given: readonly string[] = [],
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  TestClock.withLive(
    linter.check({ key: "hime5", root, configFiles: [], settings, arguments: given }),
  );

const pairsOf = (outcome: Outcome): readonly string[] =>
  pipe(
    outcome.findings,
    Arr.map(({ rule, file, line }) => `${rule} ${file}:${String(line)}`),
    Arr.sortBy(Str.Order),
  );

/** @hime5 hime5.test.boundary.refuses-no-rules */
const refusesNoRules = Effect.gen(function* refusesNoRules() {
  const root = yield* repository({
    ...FILES,
    "vite.config.ts": "export default { hime5: {} };\n",
  });
  const failure = yield* checkTool(hime5(), root).pipe(TestClock.withLive, Effect.flip);
  assert.isTrue(Str.includes("有効なルールが 0 個")(failure.message));
});

/** @hime5 hime5.test.boundary.runs-typescript-and-rust */
const runsTypeScriptAndRust = Effect.gen(function* runsTypeScriptAndRust() {
  const root = yield* repository(FILES);
  const outcome = yield* checked(root, {
    plugins: { local, rs: nativePlugin(NATIVE) },
    rules: {
      "local/concept-tag": "error",
      "local/owner-count": "error",
      "rs/small-owner": "error",
    },
  });
  assert.deepStrictEqual(pairsOf(outcome), [
    "local/concept-tag src/skipped.ts:1",
    "local/concept-tag src/status.ts:4",
    "local/owner-count src/status.ts:2",
    "rs/small-owner src/status.ts:2",
  ]);
});

/** @hime5 hime5.test.boundary.turns-one-rule-off */
const turnsOneRuleOff = Effect.gen(function* turnsOneRuleOff() {
  const root = yield* repository(FILES);
  const outcome = yield* checked(root, {
    plugins: { local, rs: nativePlugin(NATIVE) },
    rules: {
      "local/concept-tag": "off",
      "local/owner-count": "error",
      "rs/small-owner": ["error", { minimum: 2 }],
    },
  });
  assert.deepStrictEqual(pairsOf(outcome), ["local/owner-count src/status.ts:2"]);
});

/** @hime5 hime5.test.boundary.ignores-and-arguments */
const ignoresAndArguments = Effect.gen(function* ignoresAndArguments() {
  const root = yield* repository(FILES);
  const settings: Hime5Settings = {
    plugins: { local },
    rules: { "local/concept-tag": "error" },
    ignores: ["src/skipped.ts"],
  };
  const ignored = yield* checked(root, settings);
  assert.deepStrictEqual(pairsOf(ignored), ["local/concept-tag src/status.ts:4"]);
  const given = yield* checked(root, { ...settings, ignores: [] }, ["src/skipped.ts"]);
  assert.deepStrictEqual(pairsOf(given), ["local/concept-tag src/skipped.ts:1"]);
});

/** @hime5 hime5.test.boundary.reads-every-extension */
const readsEveryExtension = Effect.gen(function* readsEveryExtension() {
  const root = yield* repository({
    ...FILES,
    "src/common.cts": "export const COMMON = 3;\n",
    "src/module.mts": "export const MODULE = 4;\n",
    "src/view.tsx": "export const VIEW = 5;\n",
  });
  const outcome = yield* checked(root, {
    plugins: { local },
    rules: { "local/concept-tag": "error" },
  });
  assert.deepStrictEqual(pairsOf(outcome), [
    "local/concept-tag src/common.cts:1",
    "local/concept-tag src/module.mts:1",
    "local/concept-tag src/skipped.ts:1",
    "local/concept-tag src/status.ts:4",
    "local/concept-tag src/view.tsx:1",
  ]);
});

/** @hime5 hime5.test.boundary.unread-case */
interface UnreadCase {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  readonly given: readonly string[];
}

/** @hime5 hime5.test.boundary.unread-cases */
const UNREAD_CASES: readonly UnreadCase[] = [
  {
    name: "the repository has no tsconfig.json",
    files: { "src/skipped.ts": FILES["src/skipped.ts"] },
    given: [],
  },
  {
    name: "its tsconfig.json only refers to other config files",
    files: {
      "tsconfig.json": '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }\n',
      "tsconfig.app.json": FILES["tsconfig.json"],
      "src/skipped.ts": FILES["src/skipped.ts"],
    },
    given: [],
  },
  {
    name: "the given file is outside every project",
    files: { ...FILES, "scripts/build.ts": "export const BUILD = 6;\n" },
    given: ["scripts/build.ts"],
  },
];

const refusesUnread = ({ files, given }: UnreadCase): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* refuse() {
    const root = yield* repository(files);
    const settings: Hime5Settings = {
      plugins: { local },
      rules: { "local/concept-tag": "error" },
    };
    const failure = yield* checked(root, settings, given).pipe(Effect.flip, Effect.orDie);
    assert.isTrue(
      Str.includes("対象の TypeScript ファイル 1 個を読む tsconfig.json が無い")(failure.message),
    );
  });

layer(fixtureLayer)("hime5", (it) => {
  it.effect("refuses to run without a rule", () => refusesNoRules);

  it.effect("reports the findings of .ts, .tsx, .mts and .cts files", () => readsEveryExtension);

  it.effect.each(UNREAD_CASES)("refuses to pass when $name", refusesUnread);

  it.effect(
    "runs a rule written in Rust next to one written in TypeScript",
    () => runsTypeScriptAndRust,
    { timeout: NATIVE_TIMEOUT },
  );

  it.effect(
    "runs a rule written in Rust with options and leaves a rule turned off",
    () => turnsOneRuleOff,
    {
      timeout: NATIVE_TIMEOUT,
    },
  );

  it.effect(
    "keeps findings to the files that are not ignored and that are given",
    () => ignoresAndArguments,
  );
});

/** @hime5 hime5.test.boundary.file-start */
const FILE_START = 0;

/** @hime5 hime5.test.boundary.fixes-tags */
const fixesTags = Effect.gen(function* fixesTags() {
  const missing = "export const LIMIT = 3;\r\n";
  const tag = "/** @hime5 fixture.derived.limit */\n";
  const root = yield* repository({
    ...FILES,
    "src/missing.ts": missing,
    "src/derived.ts": `import { LIMIT } from "./missing.ts";\n\n${tag}export type Limit = typeof LIMIT;\n`,
  });
  const outcome = yield* checked(root, {
    plugins: { local },
    rules: { "local/concept-tag": "error" },
  });
  const fixes = pipe(
    outcome.findings,
    Arr.filter(({ file }) => file === "src/missing.ts" || file === "src/derived.ts"),
    Arr.map(({ file, fix }) => ({ file, fix })),
  );
  const start = 'import { LIMIT } from "./missing.ts";\n\n'.length;
  assert.deepStrictEqual(fixes, [
    { file: "src/derived.ts", fix: { range: [start, start + tag.length], text: "" } },
    {
      file: "src/missing.ts",
      fix: { range: [FILE_START, FILE_START], text: "/** @hime5 shop.missing.limit */\r\n" },
    },
  ]);
});

layer(fixtureLayer)("hime5 fixes", (it) => {
  it.effect("adds a missing tag and removes the tag of a derived declaration", () => fixesTags);
});
