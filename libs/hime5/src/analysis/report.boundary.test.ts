import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Layer, Path, Schema } from "effect";
import { expect } from "vite-plus/test";

import { DEFAULT_FILES } from "./judgement.test.fixture.ts";
import { answerOf } from "./native.ts";
import { REPORT_CASES } from "./report.test.fixture.ts";
import type { OutputCase } from "./report.test.fixture.ts";

/** @hime5 hime5.test.report.report-json */
const ReportJson = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

const repositoryOf = Effect.fn(function* repositoryOf(files: Readonly<Record<string, string>>) {
  const fixtures = yield* FixtureFiles;
  const root = yield* directoryWith({ ...DEFAULT_FILES, ...files });
  yield* fixtures.symlink(
    `${import.meta.dirname}/../../node_modules/effect`,
    `${root}/node_modules/effect`,
  );
  yield* fixtures.commitAll(root);
  return root;
});

const printsReport = Effect.fn(function* printsReport({ files, expected }: OutputCase) {
  const root = yield* repositoryOf(files);
  const printed = yield* answerOf((native) => native.report(root, false));

  expect(printed).toBe(expected);
});

/** @hime5 hime5.test.report.writes-the-report-as-json */
const writesTheReportAsJson = Effect.gen(function* writesTheReportAsJson() {
  const path = yield* Path.Path;
  const root = yield* repositoryOf({
    "src/a.ts": `/** @hime5 a.modes */
export const MODES = ["light", "dark"] as const;
export const loose: string = "dark";
`,
  });
  const text = yield* answerOf((native) => native.report(root, true));
  const report = yield* Schema.decodeEffect(ReportJson)(text);

  expect(report).toStrictEqual({
    repository: path.basename(root),
    similarShapes: [],
    equalValues: [],
    nonOwnerLiterals: [
      {
        location: "src/a.ts:3:30",
        value: "dark",
        expectedType: "string",
        owners: [
          { conceptId: "a.modes", name: "MODES", package: "fixture", location: "src/a.ts:2:14" },
        ],
      },
    ],
    restatedValues: [],
    mixedRoleConcepts: [],
    faults: [],
  });
});

/** @hime5 hime5.test.report.names-the-unreadable-config */
const namesTheUnreadableConfig = Effect.gen(function* namesTheUnreadableConfig() {
  const root = yield* repositoryOf({
    "tsconfig.json": '{"extends":"./none.json","include":["src"]}',
    "src/a.ts": "export {};\n",
  });
  const failure = yield* answerOf((native) => native.report(root, false)).pipe(Effect.flip);

  expect(failure.message).toContain("reads a TypeScript file\ntsconfig.json cannot be read: ");
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("the report of a repository", (it) => {
  it.effect.each(REPORT_CASES)("lists $name", printsReport);

  it.effect("writes the same lists as JSON", () => writesTheReportAsJson);

  it.effect("names a tsconfig.json that cannot be read", () => namesTheUnreadableConfig);
});
