import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRepository } from "#/check-concepts/index.ts";

import { encodeInspectionReportJson, formatInspectionReport } from "./format.ts";
import { reportRepository } from "./report.ts";
import { InspectionReportJson } from "./schema.ts";
import type { InspectionReport } from "./schema.ts";

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.report.dark-call-line */
const DARK_CALL_LINE = 5;

/** @hime5 hime5.test.report.light-compare-line */
const LIGHT_COMPARE_LINE = 6;

/** @hime5 hime5.test.report.step-compare-line */
const STEP_COMPARE_LINE = 7;

/** @hime5 hime5.test.report.matched-step-value */
const MATCHED_STEP_VALUE = 2;

/** @hime5 hime5.test.report.tsconfig */
const TSCONFIG = {
  compilerOptions: {
    strict: true,
    module: "nodenext",
    moduleResolution: "nodenext",
    target: "esnext",
    noEmit: true,
    skipLibCheck: true,
  },
  include: ["src"],
};

/** @hime5 hime5.test.report.domain-source */
const DOMAIN_SOURCE = pipe(
  [
    'import { Schema } from "effect";',
    "/** @hime5 app.theme-modes */",
    'export const THEME_MODES = ["light", "dark"] as const;',
    "export type ThemeMode = (typeof THEME_MODES)[number];",
    "export const ThemeModeSchema = Schema.Literals(THEME_MODES);",
    "/**",
    " * @hime5 print.paper-modes",
    " * @hime5-distinct Paper stock modes only share v1 names with UI theme modes",
    " */",
    'export const PAPER_MODES = ["dark", "light"] as const;',
    "/**",
    " * @hime5 css.media-modes",
    " * @hime5-distinct CSS prefers-color-scheme adds no-preference independently of UI theme",
    " */",
    'export type CssMediaMode = "light" | "dark" | "no-preference";',
    "/** @hime5 grid.column-options */",
    "export const COLUMN_OPTIONS = [1, 2, 3] as const;",
    "/** @hime5 retry.attempt-steps */",
    "export const ATTEMPT_STEPS = [3, 2, 1] as const;",
    "/** @hime5 app.order-record */",
    "export interface OrderRecord {",
    "  readonly id: string;",
    "  readonly title: string;",
    "  readonly total: number;",
    "}",
    "/** @hime5 billing.invoice-schema */",
    "export const InvoiceSchema = Schema.Struct({",
    "  id: Schema.String,",
    "  title: Schema.String,",
    "  total: Schema.Number,",
    "});",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.report.usage-source */
const USAGE_SOURCE = pipe(
  [
    'import { THEME_MODES, type ThemeMode } from "./domain.ts";',
    "export const acceptTheme = (mode: ThemeMode): ThemeMode => mode;",
    "acceptTheme(THEME_MODES[0]);",
    "export const logPlainText = (label: string): string => label;",
    'logPlainText("dark");',
    'export const isRawLight = (raw: string): boolean => raw === "light";',
    "export const checkStep = (step: number): boolean => step === 2;",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.report.test-file-source */
const TEST_FILE_SOURCE = pipe(
  ['import { logPlainText } from "./usage.ts";', 'logPlainText("light");', ""],
  Arr.join("\n"),
);

/** @hime5 hime5.test.report.build-fixture */
const buildFixture = Effect.gen(function* buildFixture() {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* directoryWith({
    "package.json": yield* encodeJson({
      name: "report-fixture",
      dependencies: { effect: "4.0.0" },
    }),
    "tsconfig.json": yield* encodeJson(TSCONFIG),
    "src/domain.ts": DOMAIN_SOURCE,
    "src/usage.ts": USAGE_SOURCE,
    "src/usage.test.ts": TEST_FILE_SOURCE,
  });
  yield* fixtures.symlink(
    repositoryFiles.resolve(import.meta.dirname, "..", "..", "node_modules", "effect"),
    repositoryFiles.join(root, "node_modules", "effect"),
  );
  yield* fixtures.commitAll(root);
  return root;
});

const assertClusterSections = (report: InspectionReport): void => {
  expect(
    pipe(
      report.similarShapes,
      Arr.map((cluster) =>
        pipe(
          cluster.concepts,
          Arr.map((concept) => concept.conceptId),
        ),
      ),
    ),
  ).toStrictEqual([["app.order-record", "billing.invoice-schema"]]);

  expect(
    pipe(
      report.equalValues,
      Arr.map((cluster) =>
        pipe(
          cluster.concepts,
          Arr.map((concept) => concept.conceptId),
        ),
      ),
    ),
  ).toStrictEqual([
    ["app.theme-modes", "print.paper-modes"],
    ["grid.column-options", "retry.attempt-steps"],
  ]);
};

const assertLiteralAndDistinctSections = (report: InspectionReport): void => {
  expect(
    pipe(
      report.nonOwnerLiterals,
      Arr.map((site) => [site.file, site.line, site.value, site.expectedType] as const),
    ),
  ).toStrictEqual([
    ["src/usage.ts", DARK_CALL_LINE, "dark", "string"],
    ["src/usage.ts", LIGHT_COMPARE_LINE, "light", "string"],
    ["src/usage.ts", STEP_COMPARE_LINE, MATCHED_STEP_VALUE, "number"],
  ]);

  expect(
    pipe(
      report.distinctValueSets,
      Arr.map(
        (entry) =>
          [
            entry.conceptId,
            entry.reason,
            pipe(
              entry.overlaps,
              Arr.map((overlap) => `${overlap.relation}:${overlap.conceptId}`),
            ),
          ] as const,
      ),
    ),
  ).toStrictEqual([
    [
      "css.media-modes",
      "CSS prefers-color-scheme adds no-preference independently of UI theme",
      ["extension:app.theme-modes", "extension:print.paper-modes"],
    ],
    [
      "print.paper-modes",
      "Paper stock modes only share v1 names with UI theme modes",
      ["equal:app.theme-modes", "subset:css.media-modes"],
    ],
  ]);
};

const assertFormattedSummary = (formatted: string): void => {
  expect(formatted).toContain("Similar shapes (1):");
  expect(formatted).toContain("Equal value sets (2):");
  expect(formatted).toContain("Owner literals in non-owner positions (3):");
  expect(formatted).toContain("Distinct value sets (2):");
};

/** @hime5 hime5.test.report.verifies-four-sections-and-zero-blocking */
const reportsAllFourSectionsOnACleanRepository = Effect.gen(
  function* reportsAllFourSectionsOnACleanRepository() {
    const root = yield* buildFixture;
    const blocking = yield* checkRepository(root);
    const report = yield* reportRepository(root);
    const encoded = yield* encodeInspectionReportJson(report);
    const decoded = yield* Schema.decodeEffect(InspectionReportJson)(encoded);

    assertClusterSections(report);
    assertLiteralAndDistinctSections(report);
    assertFormattedSummary(formatInspectionReport(report));

    expect(blocking).toStrictEqual([]);
    expect(decoded).toStrictEqual(report);
  },
);

layer(fixtureLayer)("reportRepository", (it) => {
  it.effect(
    "outputs similar shapes, equal value sets including numeric coincidences, non-owner literals, and @hime5-distinct rationales without blocking",
    () => reportsAllFourSectionsOnACleanRepository,
  );
});
