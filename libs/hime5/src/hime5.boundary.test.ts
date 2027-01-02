import { assert, layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import type { defineTool } from "@r_masseater/vpa";
import { lintFiles, testRepository } from "@r_masseater/vpa-lintframe/testing";
import { checkTool } from "@r_masseater/vpa/run";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import type { Scope } from "effect";
import { TestClock } from "effect/testing";

import { definePlugin, defineRule, hime5, nativePlugin } from "./hime5.ts";

type Hime5Settings = ReturnType<typeof hime5>["settings"]["Type"];

type Rule = Parameters<typeof defineRule>[0];

type Findings = Effect.Success<ReturnType<typeof lintFiles>>;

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
            file,
            line,
            column,
            message: id,
          })),
        ),
    }),
  },
});

const problemsOf = (name: NonNullable<Rule["reports"]>): ReturnType<typeof defineRule> =>
  defineRule({
    meta: { description: `Lists every ${name} problem` },
    check: ({ problems }) =>
      pipe(
        problems,
        Arr.filter(({ rule }) => rule === name),
      ),
  });

const reportsOnly = (name: NonNullable<Rule["reports"]>): ReturnType<typeof defineRule> =>
  defineRule({ ...problemsOf(name), reports: name });

const linted = (
  input: Parameters<typeof lintFiles<Hime5Settings>>[1],
): ReturnType<typeof lintFiles> => TestClock.withLive(lintFiles(hime5(), input));

const pairsOf = (findings: Findings): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ rule, file, line }) => `${rule} ${file}:${String(line)}`),
    Arr.sortBy(Str.Order),
  );

/** @hime5 hime5.test.boundary.refuses-no-rules */
const refusesNoRules = Effect.gen(function* refusesNoRules() {
  const { root } = yield* testRepository(hime5(), {
    ...FILES,
    "vite.config.ts": "export default { hime5: {} };\n",
  });
  const failure = yield* checkTool(hime5(), root).pipe(TestClock.withLive, Effect.flip);
  assert.isTrue(Str.includes("有効なルールが 0 個")(failure.message));
});

/** @hime5 hime5.test.boundary.runs-typescript-and-rust */
const runsTypeScriptAndRust = Effect.gen(function* runsTypeScriptAndRust() {
  const findings = yield* linted({
    files: FILES,
    settings: {
      plugins: { local, rs: nativePlugin(NATIVE) },
      rules: {
        "local/concept-tag": "error",
        "local/owner-count": "error",
        "rs/small-owner": "error",
      },
    },
  });
  assert.deepStrictEqual(pairsOf(findings), [
    "local/concept-tag src/skipped.ts:1",
    "local/concept-tag src/status.ts:4",
    "local/owner-count src/status.ts:2",
    "rs/small-owner src/status.ts:2",
  ]);
});

/** @hime5 hime5.test.boundary.turns-one-rule-off */
const turnsOneRuleOff = Effect.gen(function* turnsOneRuleOff() {
  const findings = yield* linted({
    files: FILES,
    settings: {
      plugins: { local, rs: nativePlugin(NATIVE) },
      rules: {
        "local/concept-tag": "off",
        "local/owner-count": "error",
        "rs/small-owner": ["error", { minimum: 2 }],
      },
    },
  });
  assert.deepStrictEqual(pairsOf(findings), ["local/owner-count src/status.ts:2"]);
});

const inCopy = (findings: Findings): Findings =>
  pipe(
    findings,
    Arr.filter(({ file }) => file === "src/copy.ts"),
  );

/** @hime5 hime5.test.boundary.asks-for-tags-of-unreported-copies */
const asksForTagsOfUnreportedCopies = Effect.gen(function* asksForTagsOfUnreportedCopies() {
  const copied = {
    ...FILES,
    "src/copy.ts": `export const COPIED = ["draft", "paid"] as const;
export const NAMED = "manifest.json";
`,
  };
  const plugins = {
    local: definePlugin({
      rules: {
        tags: reportsOnly("concept-tag"),
        copies: reportsOnly("owner-value-set"),
        texts: reportsOnly("shared-literal"),
        silent: problemsOf("shared-literal"),
      },
    }),
  };
  const sharedConstants = { words: { MANIFEST_FILE: "manifest.json" } };
  const foundUnder = (
    rules: NonNullable<Hime5Settings["rules"]>,
  ): Effect.Effect<
    readonly string[],
    Effect.Error<ReturnType<typeof linted>>,
    Effect.Services<ReturnType<typeof linted>>
  > =>
    pipe(
      linted({ files: copied, settings: { plugins, sharedConstants, rules } }),
      Effect.map((findings) => pairsOf(inCopy(findings))),
    );
  const both = yield* foundUnder({
    "local/tags": "error",
    "local/copies": "error",
    "local/texts": "error",
  });
  assert.deepStrictEqual(both, ["local/copies src/copy.ts:1", "local/texts src/copy.ts:2"]);
  const silent = yield* foundUnder({ "local/tags": "error", "local/silent": "error" });
  assert.deepStrictEqual(silent, [
    "local/silent src/copy.ts:2",
    "local/tags src/copy.ts:1",
    "local/tags src/copy.ts:2",
  ]);
});

/** @hime5 hime5.test.boundary.ignores-and-arguments */
const ignoresAndArguments = Effect.gen(function* ignoresAndArguments() {
  const settings: Hime5Settings = {
    plugins: { local },
    rules: { "local/concept-tag": "error" },
    ignores: ["src/skipped.ts"],
  };
  const ignored = yield* linted({ files: FILES, settings });
  assert.deepStrictEqual(pairsOf(ignored), ["local/concept-tag src/status.ts:4"]);
  const given = yield* linted({
    files: FILES,
    settings: { ...settings, ignores: [] },
    selected: ["src/skipped.ts"],
  });
  assert.deepStrictEqual(pairsOf(given), ["local/concept-tag src/skipped.ts:1"]);
});

/** @hime5 hime5.test.boundary.reads-every-extension */
const readsEveryExtension = Effect.gen(function* readsEveryExtension() {
  const findings = yield* linted({
    files: {
      ...FILES,
      "src/common.cts": "export const COMMON = 3;\n",
      "src/module.mts": "export const MODULE = 4;\n",
      "src/view.tsx": "export const VIEW = 5;\n",
    },
    settings: {
      plugins: { local },
      rules: { "local/concept-tag": "error" },
    },
  });
  assert.deepStrictEqual(pairsOf(findings), [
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
  {
    name: "one file is outside every project while the others are read",
    files: { ...FILES, "scripts/build.ts": "export const BUILD = 6;\n" },
    given: [],
  },
  {
    name: "one file does not parse",
    files: { ...FILES, "src/broken.ts": "export const BROKEN = [;\n" },
    given: [],
  },
];

const refusesUnread = ({ files, given }: UnreadCase): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* refuse() {
    const settings: Hime5Settings = {
      plugins: { local },
      rules: { "local/concept-tag": "error" },
    };
    const failure = yield* linted({ files, settings, selected: given }).pipe(
      Effect.flip,
      Effect.orDie,
    );
    assert.isTrue(Str.includes("対象の TypeScript ファイル 1 個を読めない")(failure.message));
  });

layer(nodeServicesLayer)("hime5", (it) => {
  it.effect("refuses to run without a rule", () => refusesNoRules);

  it.effect("reports the findings of .ts, .tsx, .mts and .cts files", () => readsEveryExtension);

  it.effect.each(UNREAD_CASES)("refuses to pass when $name", refusesUnread);

  it.effect(
    "runs a rule written in Rust next to one written in TypeScript",
    () => runsTypeScriptAndRust,
  );

  it.effect(
    "runs a rule written in Rust with options and leaves a rule turned off",
    () => turnsOneRuleOff,
  );

  it.effect(
    "asks for the tag of a copy when the rule of the copy is off",
    () => asksForTagsOfUnreportedCopies,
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
  const findings = yield* linted({
    files: {
      ...FILES,
      "src/missing.ts": missing,
      "src/derived.ts": `import { LIMIT } from "./missing.ts";\n\n${tag}export type Limit = typeof LIMIT;\n`,
    },
    settings: {
      plugins: { local },
      rules: { "local/concept-tag": "error" },
    },
  });
  const fixes = pipe(
    findings,
    Arr.filter(({ file }) => file === "src/missing.ts" || file === "src/derived.ts"),
    Arr.map(({ file, fix }) => ({ file, fix })),
  );
  const start = 'import { LIMIT } from "./missing.ts";\n\n'.length;
  assert.deepStrictEqual(fixes, [
    { file: "src/derived.ts", fix: { start, end: start + tag.length, text: "" } },
    {
      file: "src/missing.ts",
      fix: { start: FILE_START, end: FILE_START, text: "/** @hime5 shop.missing.limit */\r\n" },
    },
  ]);
});

layer(nodeServicesLayer)("hime5 fixes", (it) => {
  it.effect("adds a missing tag and removes the tag of a derived declaration", () => fixesTags);
});
