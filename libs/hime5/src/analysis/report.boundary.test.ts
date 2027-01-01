import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { answerOf } from "./native.ts";
import { readRepository } from "./reading.ts";
import type { InspectionReport } from "./report-schema.ts";
import { reportRepository } from "./report.ts";

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.report.dark-call-line */
const DARK_CALL_LINE = 5;

/** @hime5 hime5.test.report.light-compare-line */
const LIGHT_COMPARE_LINE = 6;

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

/** @hime5 hime5.test.report.positions-source */
const POSITIONS_SOURCE = pipe(
  [
    "export const plain = (label: string): string => label;",
    'plain("dark");',
    "export const maybe = (label?: string | number): unknown => label;",
    'maybe("dark");',
    "export const isDark = <Label extends string>(label: Label): boolean =>",
    '  label === "dark";',
    'export const paint = (shade: "dark" | "pale" | undefined): unknown => shade;',
    'paint("dark");',
    'export const only = (shade: "dark"): unknown => shade;',
    'only("dark");',
    'plain("");',
    'plain("0");',
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.report.lists-only-literals-that-an-owner-can-replace */
const listsOnlyLiteralsThatAnOwnerCanReplace = Effect.gen(
  function* listsOnlyLiteralsThatAnOwnerCanReplace() {
    const fixtures = yield* FixtureFiles;
    const tsconfig = yield* encodeJson(TSCONFIG);
    const root = yield* directoryWith({
      "package.json": yield* encodeJson({ name: "root" }),
      "packages/theme/package.json": yield* encodeJson({ name: "theme" }),
      "packages/theme/tsconfig.json": tsconfig,
      "packages/theme/src/modes.ts":
        '/** @hime5 theme.modes */\nexport const MODES = ["light", "dark", "", "0"] as const;\n',
      "packages/theme/src/positions.ts": POSITIONS_SOURCE,
      "packages/shop/package.json": yield* encodeJson({
        name: "shop",
        devDependencies: { theme: "workspace:*" },
      }),
      "packages/shop/tsconfig.json": tsconfig,
      "packages/shop/src/positions.ts": POSITIONS_SOURCE,
      "packages/apart/package.json": yield* encodeJson({ name: "apart" }),
      "packages/apart/tsconfig.json": tsconfig,
      "packages/apart/src/positions.ts": POSITIONS_SOURCE,
    });
    yield* fixtures.commitAll(root);
    const report = yield* reportRepository(root);

    expect(
      pipe(
        report.nonOwnerLiterals,
        Arr.map((site) => site.location),
      ),
    ).toStrictEqual([
      "packages/shop/src/positions.ts:2:7",
      "packages/shop/src/positions.ts:4:7",
      "packages/shop/src/positions.ts:6:13",
      "packages/theme/src/positions.ts:2:7",
      "packages/theme/src/positions.ts:4:7",
      "packages/theme/src/positions.ts:6:13",
    ]);
  },
);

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
  expect(formatted).toContain("Owner literals in non-owner positions (2):");
  expect(formatted).toContain("Distinct value sets (2):");
};

/** @hime5 hime5.test.report.verifies-four-sections-and-zero-blocking */
const reportsAllFourSectionsOnACleanRepository = Effect.gen(
  function* reportsAllFourSectionsOnACleanRepository() {
    const root = yield* buildFixture;
    const { problems } = yield* readRepository(root);
    const report = yield* reportRepository(root);
    const printed = yield* answerOf((native) => native.report(root, false));

    assertClusterSections(report);
    assertLiteralAndDistinctSections(report);
    assertFormattedSummary(printed);

    expect(problems).toStrictEqual([]);
  },
);

layer(fixtureLayer)("reportRepository", (it) => {
  it.effect(
    "outputs similar shapes, equal value sets including numeric coincidences, non-owner literals, and @hime5-distinct rationales without blocking",
    () => reportsAllFourSectionsOnACleanRepository,
  );

  it.effect(
    "lists a literal only where its position takes every value of the owner, the value is a name and its package can import the owner",
    () => listsOnlyLiteralsThatAnOwnerCanReplace,
  );
});
