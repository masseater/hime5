import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Option,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { expect } from "vite-plus/test";

import { CONCEPT_TAG_RULE } from "./concept-tags.ts";
import { checkRepository, formatTagMissing, projectFactsInParallel, tagMissing } from "./index.ts";
import { writeMissingTags } from "./tag-missing.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const linesOf = (lines: readonly string[]): string => Arr.join([...lines, ""], "\n");

/** @hime5 hime5.test.tag-missing.tsconfig */
const TSCONFIG = stringifyUnknown({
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

/** @hime5 hime5.test.tag-missing.package-json */
const PACKAGE_JSON = stringifyUnknown({
  name: "@scope/fixture-pkg",
  dependencies: { "@r_masseater/upstream-pkg": "1.0.0" },
});

/** @hime5 hime5.test.tag-missing.upstream-manifest */
const UPSTREAM_MANIFEST = stringifyUnknown({
  name: "@r_masseater/upstream-pkg",
  types: "./index.d.ts",
});

const fixtureRepository = Effect.fn(function* fixtureRepository(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const tsconfig = yield* TSCONFIG;
  const packageJson = yield* PACKAGE_JSON;
  const upstreamManifest = yield* UPSTREAM_MANIFEST;
  const root = yield* directoryWith({
    "package.json": packageJson,
    "tsconfig.json": tsconfig,
    "node_modules/@r_masseater/upstream-pkg/package.json": upstreamManifest,
    "node_modules/@r_masseater/upstream-pkg/index.d.ts": linesOf([
      "/** @hime5 fixture-pkg.upstream-clash.status */",
      'export declare const UPSTREAM_STATUSES: readonly ["open", "closed"];',
    ]),
    ...files,
  });
  yield* fixtures.symlink(
    repositoryFiles.resolve(import.meta.dirname, "..", "..", "node_modules", "effect"),
    repositoryFiles.join(root, "node_modules", "effect"),
  );
  yield* fixtures.commitAll(root);
  return root;
});

const textsOf = Effect.fn(function* textsOf(root: string, names: readonly string[]) {
  const files = yield* RepositoryFiles;
  const texts = yield* Effect.forEach(
    names,
    (name) =>
      files
        .readFile(files.join(root, name))
        .pipe(Effect.map((text) => [name, Option.getOrElse(text, () => "")] as const)),
    { concurrency: 1 },
  );
  return Rec.fromEntries(texts);
});

const conceptTagFindingsIn = Effect.fn(function* conceptTagFindingsIn(root: string) {
  const files = yield* RepositoryFiles;
  const problems = yield* checkRepository(root);
  return pipe(
    problems,
    Arr.filter((problem) => problem.rule === CONCEPT_TAG_RULE),
    Arr.map((problem) => `${files.relative(root, problem.file)}:${String(problem.line)}`),
  );
});

const tagged = Effect.fn(function* tagged(sources: Readonly<Record<string, string>>) {
  const files = yield* RepositoryFiles;
  const root = yield* fixtureRepository(sources);
  const result = yield* tagMissing(root);
  const texts = yield* textsOf(root, Rec.keys(sources));
  const findings = yield* conceptTagFindingsIn(root);
  return {
    result,
    texts,
    findings,
    output: formatTagMissing((file) => files.relative(root, file))(result),
  };
});

/** @hime5 hime5.test.tag-missing.excluded-source */
const EXCLUDED_SOURCE = linesOf([
  'import { Schema } from "effect";',
  "/** @hime5 fixture-pkg.owner.kinds */",
  'export const KINDS = ["a", "b"] as const;',
  "export type Kind = (typeof KINDS)[number];",
  "export const KIND_SCHEMA = Schema.Literals(KINDS);",
  "/** @hime5 fixture-pkg.owner.shape */",
  "export interface Shape {",
  "  readonly kind: Kind;",
  "}",
  'export const SHAPE: Shape = { kind: "a" };',
  'export const OTHER_SHAPE = { kind: "b" } satisfies Shape;',
  "export const make = (kind: Kind): Shape => ({ kind });",
  "export class Maker {}",
  "export type Box<T> = { readonly value: T };",
  "declare const AMBIENT: number;",
]);

/** @hime5 hime5.test.tag-missing.tags-targets-and-leaves-exclusions */
const tagsTargetsAndLeavesExclusions = Effect.gen(function* tagsTargetsAndLeavesExclusions() {
  const outcome = yield* tagged({
    "src/owner.ts": EXCLUDED_SOURCE,
    "src/retry-policy.ts": linesOf([
      "export const MAX_RETRY_COUNT = 3;",
      "export interface RetryPlan {",
      "  readonly attempts: number;",
      "}",
      "export type HTTPRetryMode = { readonly mode: string };",
    ]),
    "src/limits/index.ts": linesOf(["export const pageLimit = 20;"]),
  });

  expect(outcome.texts).toStrictEqual({
    "src/owner.ts": EXCLUDED_SOURCE,
    "src/retry-policy.ts": linesOf([
      "/** @hime5 fixture-pkg.retry-policy.max-retry-count */",
      "export const MAX_RETRY_COUNT = 3;",
      "/** @hime5 fixture-pkg.retry-policy.retry-plan */",
      "export interface RetryPlan {",
      "  readonly attempts: number;",
      "}",
      "/** @hime5 fixture-pkg.retry-policy.http-retry-mode */",
      "export type HTTPRetryMode = { readonly mode: string };",
    ]),
    "src/limits/index.ts": linesOf([
      "/** @hime5 fixture-pkg.limits.page-limit */",
      "export const pageLimit = 20;",
    ]),
  });
  expect(outcome.result.skipped).toStrictEqual([]);
  expect(outcome.findings).toStrictEqual([]);
});

/** @hime5 hime5.test.tag-missing.adds-to-existing-blocks */
const addsToExistingBlocks = Effect.gen(function* addsToExistingBlocks() {
  const outcome = yield* tagged({
    "src/flags.ts": linesOf([
      "/** @internal */",
      "export const DEBUG_FLAG = true;",
      "/**",
      " * Shared retry limit.",
      " * @internal",
      " */",
      "export const RETRY_LIMIT = 5;",
      "/**",
      " * @stability experimental */",
      "export interface Options {",
      "  readonly verbose: boolean;",
      "}",
    ]),
  });

  expect(outcome.texts).toStrictEqual({
    "src/flags.ts": linesOf([
      "/**",
      " * @internal",
      " * @hime5 fixture-pkg.flags.debug-flag",
      " */",
      "export const DEBUG_FLAG = true;",
      "/**",
      " * Shared retry limit.",
      " * @internal",
      " * @hime5 fixture-pkg.flags.retry-limit",
      " */",
      "export const RETRY_LIMIT = 5;",
      "/**",
      " * @stability experimental",
      " * @hime5 fixture-pkg.flags.options",
      " */",
      "export interface Options {",
      "  readonly verbose: boolean;",
      "}",
    ]),
  });
  expect(outcome.findings).toStrictEqual([]);
});

/** @hime5 hime5.test.tag-missing.clash-source */
const CLASH_SOURCE = linesOf([
  "export const STATUS = 1;",
  "export const pageSize = 10;",
  "export const PAGE_SIZE = 20;",
  "export const LEFT = 1, RIGHT = 2;",
]);

/** @hime5 hime5.test.tag-missing.taken-source */
const TAKEN_SOURCE = linesOf([
  "/** @hime5 fixture-pkg.taken.limit */",
  "export const OTHER_LIMIT = 1;",
  "export const LIMIT = 2;",
]);

/** @hime5 hime5.test.tag-missing.skips-clashing-ids */
const skipsClashingIds = Effect.gen(function* skipsClashingIds() {
  const outcome = yield* tagged({
    "src/upstream-clash.ts": CLASH_SOURCE,
    "src/taken.ts": TAKEN_SOURCE,
  });

  expect(outcome.texts).toStrictEqual({
    "src/upstream-clash.ts": linesOf([
      "export const STATUS = 1;",
      "/** @hime5 fixture-pkg.upstream-clash.page-size */",
      "export const pageSize = 10;",
      "export const PAGE_SIZE = 20;",
      "export const LEFT = 1, RIGHT = 2;",
    ]),
    "src/taken.ts": TAKEN_SOURCE,
  });
  expect(
    pipe(
      outcome.result.skipped,
      Arr.map((skipped) => `${String(skipped.line)} ${skipped.name} ${skipped.conceptId}`),
    ),
  ).toStrictEqual([
    "3 LIMIT fixture-pkg.taken.limit",
    "1 STATUS fixture-pkg.upstream-clash.status",
    "3 PAGE_SIZE fixture-pkg.upstream-clash.page-size",
    "4 LEFT fixture-pkg.upstream-clash.left",
    "4 RIGHT fixture-pkg.upstream-clash.right",
  ]);
});

/** @hime5 hime5.test.tag-missing.guides-to-check-and-report */
const guidesToCheckAndReport = Effect.gen(function* guidesToCheckAndReport() {
  const outcome = yield* tagged({
    "src/taken.ts": linesOf([
      "/** @hime5 fixture-pkg.taken.limit */",
      "export const OTHER_LIMIT = 1;",
      "export const LIMIT = 2;",
      "export const WIDTH = 3;",
    ]),
  });

  expect(outcome.output).toBe(
    Str.trimEnd(
      linesOf([
        "Tagged 1 declaration(s) in 1 file(s).",
        "Skipped 1 declaration(s):",
        "- src/taken.ts:3 LIMIT fixture-pkg.taken.limit: the concept id is already defined",
        "",
        "Next, finish both steps before you stop:",
        "1. Run `vp run hime5` and fix every finding it reports, including the skipped declarations above.",
        "2. Run `hime5 report` and merge the similar shapes, equal value sets and owner literals in non-owner positions that it lists, or rename a concept whose id does not name what it means.",
      ]),
    ),
  );
});

const decodedWhole = (bytes: Uint8Array): string =>
  new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

/** @hime5 hime5.test.tag-missing.keeps-line-breaks-and-mark */
const keepsLineBreaksAndMark = Effect.gen(function* keepsLineBreaksAndMark() {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* RepositoryFiles;
  const root = yield* fixtureRepository({
    "src/windows.ts": "\uFEFFexport const LIMIT = 3;\r\nexport const WIDTH = 4;\r\n",
  });
  yield* tagMissing(root);
  const written = yield* fs.readFile(files.join(root, "src/windows.ts"));

  expect(decodedWhole(written)).toBe(
    "\uFEFF/** @hime5 fixture-pkg.windows.limit */\r\nexport const LIMIT = 3;\r\n/** @hime5 fixture-pkg.windows.width */\r\nexport const WIDTH = 4;\r\n",
  );
});

/** @hime5 hime5.test.tag-missing.leaves-a-file-saved-meanwhile */
const leavesAFileSavedMeanwhile = Effect.gen(function* leavesAFileSavedMeanwhile() {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const saved = linesOf(["export const LIMIT = 3;", "export const saved = 'by the editor';"]);
  const root = yield* fixtureRepository({
    "src/kept.ts": linesOf(["export const LIMIT = 3;"]),
    "src/written.ts": linesOf(["export const WIDTH = 4;"]),
  });
  const facts = yield* projectFactsInParallel(root);
  yield* fixtures.writeFile(files.join(root, "src/kept.ts"), saved);
  const result = yield* writeMissingTags(facts);
  const texts = yield* textsOf(root, ["src/kept.ts", "src/written.ts"]);

  expect(texts).toStrictEqual({
    "src/kept.ts": saved,
    "src/written.ts": linesOf([
      "/** @hime5 fixture-pkg.written.width */",
      "export const WIDTH = 4;",
    ]),
  });
  expect(
    pipe(
      result.skipped,
      Arr.map(
        ({ file, line, reason }) => `${files.relative(root, file)}:${String(line)} ${reason}`,
      ),
    ),
  ).toStrictEqual([
    "src/kept.ts:1 the file on disk is no longer the text that was read, so run the command again",
  ]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer), { excludeTestServices: true })(
  "tag-missing",
  (it) => {
    it.effect(
      "tags every declaration the concept-tag check reports and leaves excluded ones untouched",
      () => tagsTargetsAndLeavesExclusions,
    );

    it.effect(
      "adds the tag inside an existing single-line or multi-line JSDoc block",
      () => addsToExistingBlocks,
    );

    it.effect(
      "skips ids defined in the repository, in an upstream .d.ts or earlier in the run, and shared statements",
      () => skipsClashingIds,
    );

    it.effect(
      "ends its output with the vp run hime5 and hime5 report steps",
      () => guidesToCheckAndReport,
    );

    it.effect(
      "writes with the line breaks of the file and keeps its byte order mark",
      () => keepsLineBreaksAndMark,
    );

    it.effect(
      "leaves a file that was saved after it was read, and tells to run again",
      () => leavesAFileSavedMeanwhile,
    );
  },
);
