import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { similarShapes } from "./similar-shapes.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.similar-shapes.default-files */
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

/** @hime5 hime5.test.similar-shapes.start */
const START = 0;

const stripColonTail = (line: string): string =>
  Option.match(Str.indexOf(": ")(line), {
    onNone: () => line,
    onSome: (index) => Str.slice(START, index)(line),
  });

const stripParens = (text: string): string =>
  pipe(
    Str.indexOf(" (")(text),
    Option.flatMap((open) =>
      pipe(
        Str.indexOf(")")(Str.slice(open + " (".length)(text)),
        Option.map(
          (close) =>
            `${Str.slice(START, open)(text)}${stripParens(Str.slice(open + " (".length + close + ")".length)(text))}`,
        ),
      ),
    ),
    Option.getOrElse(() => text),
  );

const stripPairDetail = (line: string): string => stripParens(stripColonTail(line));

const similarPairsIn = Effect.fn("similarPairsIn")(function* similarPairsIn(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const lines = yield* similarShapes(root);
  return pipe(lines, Arr.map(stripPairDetail));
});

/** @hime5 hime5.test.similar-shapes.lists-types-with-nearly-the-same-properties */
const listsTypesWithNearlyTheSameProperties = Effect.gen(
  function* listsTypesWithNearlyTheSameProperties() {
    const pairs = yield* similarPairsIn({
      "src/a.ts": pipe(
        [
          "/** @hime5 a.report */",
          "export interface Report {",
          "  readonly line: number;",
          "  readonly column: number;",
          "  readonly message: string;",
          "}",
          "/** @hime5 a.size */",
          "export interface Size {",
          "  readonly width: number;",
          "  readonly height: number;",
          "  readonly depth: number;",
          "}",
          "",
        ],
        Arr.join("\n"),
      ),
      "src/b.ts": pipe(
        [
          "/** @hime5 b.finding */",
          "export type Finding = {",
          "  readonly line: number;",
          "  readonly column: number;",
          "  readonly message: string;",
          "  readonly rule: string;",
          "};",
          "/** @hime5 b.box */",
          "export interface Box {",
          "  readonly width: number;",
          "  readonly height: string;",
          "  readonly depth: number;",
          "}",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(pairs).toStrictEqual(["a.report ~ b.finding"]);
  },
);

/** @hime5 hime5.test.similar-shapes.compares-only-own-properties */
const comparesOnlyOwnProperties = Effect.gen(function* comparesOnlyOwnProperties() {
  const pairs = yield* similarPairsIn({
    "src/a.ts": pipe(
      [
        "/** @hime5 a.report */",
        "export interface Report {",
        "  readonly line: number;",
        "  readonly column: number;",
        "  readonly message: string;",
        "}",
        "/** @hime5 a.finding */",
        "export interface Finding extends Report {",
        "  readonly rule: string;",
        "}",
        "/** @hime5 a.place */",
        'export type Place = Pick<Report, "line" | "column">;',
        "",
      ],
      Arr.join("\n"),
    ),
    "src/a.test.ts": pipe(
      [
        "/** @hime5 a.test.report */",
        "export interface TestReport {",
        "  readonly line: number;",
        "  readonly column: number;",
        "  readonly message: string;",
        "}",
        "",
      ],
      Arr.join("\n"),
    ),
  });

  expect(pairs).toStrictEqual([]);
});

/** @hime5 hime5.test.similar-shapes.includes-schema-struct */
const includesTaggedSchemaStructConstants = Effect.gen(
  function* includesTaggedSchemaStructConstants() {
    const packageJson = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))({
      name: "fixture",
      dependencies: { effect: "4.0.0" },
    });
    const pairs = yield* similarPairsIn({
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import { Schema } from "effect";',
          "/** @hime5 a.report */",
          "export interface Report {",
          "  readonly line: number;",
          "  readonly column: number;",
          "  readonly message: string;",
          "}",
          "/** @hime5 a.report-schema */",
          "export const ReportSchema = Schema.Struct({",
          "  line: Schema.Number,",
          "  column: Schema.Number,",
          "  message: Schema.String,",
          "});",
          "/** @hime5 a.extended-schema */",
          "export const ExtendedSchema = Schema.Struct({",
          "  ...ReportSchema.fields,",
          "  rule: Schema.String,",
          "});",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(pairs).toStrictEqual(["a.report ~ a.report-schema"]);
  },
);

layer(fixtureLayer)("similar shapes", (it) => {
  it.effect(
    "lists types whose own properties are nearly the same",
    () => listsTypesWithNearlyTheSameProperties,
  );

  it.effect("compares only properties a type declares itself", () => comparesOnlyOwnProperties);

  it.effect(
    "includes @hime5-tagged Schema.Struct constants and compares only own properties",
    () => includesTaggedSchemaStructConstants,
  );
});
