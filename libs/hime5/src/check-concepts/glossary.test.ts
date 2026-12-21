import { layer } from "@effect/vitest";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRepository } from "./check.ts";
import type { RepositoryOptions } from "./repository-problems.ts";

const stringify = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.glossary.glossary-package */
const GLOSSARY_PACKAGE = "@fixture/glossary";

/** @hime5 hime5.test.glossary.with-glossary */
const WITH_GLOSSARY: RepositoryOptions = { glossary: GLOSSARY_PACKAGE };

/** @hime5 hime5.test.glossary.glossary-source */
const GLOSSARY_SOURCE = pipe(
  [
    "/** @hime5 glossary.agent-documents */",
    'export const AGENT_DOCUMENTS = { skill: "SKILL.md", agents: "AGENTS.md" } as const;',
    "/** @hime5 glossary.license-file */",
    'export const LICENSE_FILE = "LICENSE";',
    "/** @hime5 glossary.retry-limit */",
    "export const RETRY_LIMIT = 3;",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.glossary.consumer-source */
const CONSUMER_SOURCE = pipe(
  [
    'import { join } from "node:path";',
    "",
    'export const skillPath = (directory: string): string => join(directory, "SKILL.md");',
    'export const isAgents = (name: string): boolean => name === "AGENTS.md";',
    'export const SKILL_FILE = "SKILL.md";',
    'export const licensePath = (directory: string): string => join(directory, "LICENSE");',
    "export const retries = (attempt: number): boolean => attempt < 3;",
    "",
  ],
  Arr.join("\n"),
);

const workspaceFiles = Effect.fn(function* workspaceFiles(
  consumer: Readonly<Record<string, string>>,
) {
  const tsconfig = yield* stringify({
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
  return {
    "packages/glossary/package.json": yield* stringify({ name: GLOSSARY_PACKAGE }),
    "packages/glossary/tsconfig.json": tsconfig,
    "packages/glossary/src/index.ts": GLOSSARY_SOURCE,
    "packages/app/package.json": yield* stringify({
      name: "@fixture/app",
      dependencies: { [GLOSSARY_PACKAGE]: "workspace:*" },
    }),
    "packages/app/tsconfig.json": tsconfig,
    "packages/other/package.json": yield* stringify({ name: "@fixture/other" }),
    "packages/other/tsconfig.json": tsconfig,
    ...consumer,
  };
});

const problemsOfRule = Effect.fn(function* problemsOfRule(
  rule: string,
  consumer: Readonly<Record<string, string>>,
  options: RepositoryOptions,
) {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const workspace = yield* workspaceFiles(consumer);
  const root = yield* directoryWith(workspace);
  yield* fixtures.commitAll(root);
  const found = yield* checkRepository(root, [], options);
  return pipe(
    found,
    Arr.filter((problem: Problem) => problem.rule === rule),
    Arr.map((problem) => ({
      place: `${files.relative(root, problem.file)}:${String(problem.line)}`,
      message: problem.message,
    })),
  );
});

const problemsOf = (
  consumer: Readonly<Record<string, string>>,
  options: RepositoryOptions,
): ReturnType<typeof problemsOfRule> => problemsOfRule("owned-literal", consumer, options);

const placesOf = (found: readonly { readonly place: string }[]): readonly string[] =>
  pipe(
    found,
    Arr.map(({ place }) => place),
  );

/** @hime5 hime5.test.glossary.honours-single-value-glossary-constants */
const honoursSingleValueGlossaryConstants = Effect.gen(
  function* honoursSingleValueGlossaryConstants() {
    const found = yield* problemsOf({ "packages/app/src/use.ts": CONSUMER_SOURCE }, WITH_GLOSSARY);

    expect(placesOf(found)).toStrictEqual([
      "packages/app/src/use.ts:3",
      "packages/app/src/use.ts:4",
      "packages/app/src/use.ts:5",
      "packages/app/src/use.ts:6",
    ]);
    expect(
      pipe(
        found,
        Arr.map(({ message }) => message),
      ),
    ).toStrictEqual([
      '"SKILL.md" is a value of glossary.agent-documents (AGENT_DOCUMENTS). Read it as AGENT_DOCUMENTS.skill instead of writing the literal.',
      '"AGENTS.md" is a value of glossary.agent-documents (AGENT_DOCUMENTS). Read it as AGENT_DOCUMENTS.agents instead of writing the literal.',
      '"SKILL.md" is a value of glossary.agent-documents (AGENT_DOCUMENTS). Read it as AGENT_DOCUMENTS.skill instead of writing the literal.',
      '"LICENSE" is a value of glossary.license-file (LICENSE_FILE). Read it as LICENSE_FILE instead of writing the literal.',
    ]);
  },
);

/** @hime5 hime5.test.glossary.repository-owners-need-two-values */
const repositoryOwnersNeedTwoValues = Effect.gen(function* repositoryOwnersNeedTwoValues() {
  const found = yield* problemsOf({ "packages/app/src/use.ts": CONSUMER_SOURCE }, {});

  expect(placesOf(found)).toStrictEqual([
    "packages/app/src/use.ts:3",
    "packages/app/src/use.ts:4",
    "packages/app/src/use.ts:5",
  ]);
});

/** @hime5 hime5.test.glossary.exemptions */
const exemptsTestsNumbersSpecifiersDistinctRangesAndTheGlossary = Effect.gen(
  function* exemptsTestsNumbersSpecifiersDistinctRangesAndTheGlossary() {
    const found = yield* problemsOf(
      {
        "packages/app/src/use.test.ts": pipe(
          [
            'import { join } from "node:path";',
            'export const expected = join("a", "SKILL.md");',
            "",
          ],
          Arr.join("\n"),
        ),
        "packages/app/src/numbers.ts": pipe(
          ["export const attempts = [1, 2, 3].map((step) => step + 3);", ""],
          Arr.join("\n"),
        ),
        "packages/app/src/specifier.ts": pipe(
          ['import type { Shape } from "LICENSE";', "export type Alias = Shape;", ""],
          Arr.join("\n"),
        ),
        "packages/app/src/distinct.ts": pipe(
          [
            "/**",
            " * @hime5 app.skill-names",
            " * @hime5-distinct Names of files that only look like the agent documents",
            " */",
            'export const SKILL_NAMES = ["SKILL.md", "SKILLS.md"] as const;',
            "",
          ],
          Arr.join("\n"),
        ),
        "packages/glossary/src/more.ts": pipe(
          ['export const joined = ["LICENSE", "SKILL.md"].join("/");', ""],
          Arr.join("\n"),
        ),
      },
      WITH_GLOSSARY,
    );

    expect(placesOf(found)).toStrictEqual([]);
  },
);

/** @hime5 hime5.test.glossary.limits-owners-to-reachable-packages */
const limitsOwnersToReachablePackages = Effect.gen(function* limitsOwnersToReachablePackages() {
  const found = yield* problemsOf(
    {
      "packages/app/src/own.ts": pipe(
        [
          "/** @hime5 app.modes */",
          'export const MODES = ["fast", "slow"] as const;',
          'export const mode = (): string => "fast";',
          "",
        ],
        Arr.join("\n"),
      ),
      "packages/other/src/use.ts": pipe(
        ['export const documents = (): readonly string[] => ["SKILL.md", "fast", "LICENSE"];', ""],
        Arr.join("\n"),
      ),
    },
    WITH_GLOSSARY,
  );

  expect(placesOf(found)).toStrictEqual(["packages/app/src/own.ts:3"]);
});

/** @hime5 hime5.test.glossary.published-glossary */
const PUBLISHED_GLOSSARY = "published-glossary";

/** @hime5 hime5.test.glossary.reads-published-glossary */
const readsAPublishedGlossary = Effect.gen(function* readsAPublishedGlossary() {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const tsconfig = yield* stringify({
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
  const root = yield* directoryWith({
    "package.json": yield* stringify({
      name: "fixture",
      dependencies: { [PUBLISHED_GLOSSARY]: "1.0.0" },
    }),
    "tsconfig.json": tsconfig,
    [`node_modules/${PUBLISHED_GLOSSARY}/package.json`]: yield* stringify({
      name: PUBLISHED_GLOSSARY,
      types: "./index.d.ts",
    }),
    [`node_modules/${PUBLISHED_GLOSSARY}/index.d.ts`]: pipe(
      ["/** @hime5 glossary.skill-file */", 'export declare const SKILL_FILE = "SKILL.md";', ""],
      Arr.join("\n"),
    ),
    "src/use.ts": 'export const name = (): string => "SKILL.md";\n',
  });
  yield* fixtures.commitAll(root);
  const found = yield* checkRepository(root, [], { glossary: PUBLISHED_GLOSSARY });
  const without = yield* checkRepository(root);

  expect(
    pipe(
      found,
      Arr.map(
        (problem) =>
          `${files.relative(root, problem.file)}:${String(problem.line)} ${problem.message}`,
      ),
    ),
  ).toStrictEqual([
    'src/use.ts:1 "SKILL.md" is a value of glossary.skill-file (SKILL_FILE). Read it as SKILL_FILE instead of writing the literal.',
  ]);
  expect(without).toStrictEqual([]);
});

/** @hime5 hime5.test.glossary.literal-only-accepts */
const LITERAL_ONLY_ACCEPTED = pipe(
  [
    'import type { Shape } from "./shape.ts";',
    'export { SHAPES } from "./shape.ts";',
    'export const FILE_NAMES = { skill: "SKILL.md", agents: "AGENTS.md", limit: -1, on: true, none: null } as const;',
    "export const PATTERNS = [`a`, 'b'] satisfies readonly string[];",
    "export type FileKey = keyof typeof FILE_NAMES;",
    "export type FileName = (typeof FILE_NAMES)[FileKey];",
    'export type Level = "low" | "high" | 3;',
    "export interface Entry {",
    "  readonly level: Level;",
    '  readonly tuple: readonly [1, "a"];',
    "}",
    "export type Alias = Shape;",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.glossary.literal-only-rejected */
const LITERAL_ONLY_REJECTED = pipe(
  [
    'import { join } from "node:path";',
    "export const joined = join('a', 'b');",
    "export const pattern = /a+/u;",
    "export function build(): string {",
    '  return "a";',
    "}",
    "const BASE = { a: 1 };",
    "export const COPY = { ...BASE };",
    "export let counter = 0;",
    'const key = "k";',
    "export const COMPUTED = { [key]: 1 };",
    'export const CONCATENATED = "a" + key;',
    "export class Holder {}",
    "export type Widened = string;",
    "console.log(1);",
    'export const FINE = "fine";',
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.glossary.literal-only */
const keepsTheGlossaryToLiterals = Effect.gen(function* keepsTheGlossaryToLiterals() {
  const found = yield* problemsOfRule(
    "glossary-literal-only",
    {
      "packages/glossary/src/shape.ts":
        'export type Shape = "round" | "square";\nexport const SHAPES = ["round", "square"] as const;\n',
      "packages/glossary/src/accepted.ts": LITERAL_ONLY_ACCEPTED,
      "packages/glossary/src/rejected.ts": LITERAL_ONLY_REJECTED,
      "packages/glossary/src/rejected.test.ts": "export const run = () => 1;\n",
      "packages/app/src/free.ts": "export const run = (): number => Math.max(1, 2);\n",
    },
    WITH_GLOSSARY,
  );

  expect(placesOf(found)).toStrictEqual([
    "packages/glossary/src/rejected.ts:1",
    "packages/glossary/src/rejected.ts:2",
    "packages/glossary/src/rejected.ts:3",
    "packages/glossary/src/rejected.ts:4",
    "packages/glossary/src/rejected.ts:7",
    "packages/glossary/src/rejected.ts:8",
    "packages/glossary/src/rejected.ts:9",
    "packages/glossary/src/rejected.ts:10",
    "packages/glossary/src/rejected.ts:11",
    "packages/glossary/src/rejected.ts:12",
    "packages/glossary/src/rejected.ts:13",
    "packages/glossary/src/rejected.ts:14",
    "packages/glossary/src/rejected.ts:15",
  ]);

  const withoutGlossary = yield* problemsOfRule("glossary-literal-only", {}, {});

  expect(withoutGlossary).toStrictEqual([]);
});

layer(fixtureLayer)("glossary", (it) => {
  it.effect(
    "keeps the files of the glossary package to literals",
    () => keepsTheGlossaryToLiterals,
  );

  it.effect("reads the constants of a published glossary package", () => readsAPublishedGlossary);

  it.effect(
    "reads the exported constants of the glossary package as owners, single values included",
    () => honoursSingleValueGlossaryConstants,
  );

  it.effect(
    "keeps two values as the rule for owners outside the glossary",
    () => repositoryOwnersNeedTwoValues,
  );

  it.effect(
    "applies owners only in their own package and in the packages that depend on it",
    () => limitsOwnersToReachablePackages,
  );

  it.effect(
    "exempts tests, numbers, module specifiers, distinct ranges and the glossary's own files",
    () => exemptsTestsNumbersSpecifiersDistinctRangesAndTheGlossary,
  );
});
