import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRepository } from "./check.ts";
import { glossaryLiterals } from "./glossary-literals.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const linesOf = (lines: readonly string[]): string => Arr.join([...lines, ""], "\n");

/** @hime5 hime5.test.glossary-literals.glossaries */
const GLOSSARIES = {
  "@scope/glossary": {
    MARKDOWN_EXTENSION: ".md",
    TEST_FILE_EXTENSIONS: [".ts", ".tsx"],
  },
};

/** @hime5 hime5.test.glossary-literals.glossary-source */
const GLOSSARY_SOURCE = linesOf([
  "/** @hime5 fixture.glossary.markdown-extension */",
  'export const MARKDOWN_EXTENSION = ".md";',
  "/** @hime5 fixture.glossary.test-file-extensions */",
  'export const TEST_FILE_EXTENSIONS = [".ts", ".tsx"] as const;',
]);

/** @hime5 hime5.test.glossary-literals.user-source */
const USER_SOURCE = linesOf([
  "/** @hime5 fixture.user.markdown */",
  'export const MARKDOWN_EXTENSION = ".md";',
  "/** @hime5 fixture.user.extension */",
  'export type Extension = ".md" | ".txt";',
  "/** @hime5 fixture.user.by-file */",
  'export const BY_FILE = { ".tsx": 1 };',
  'export const isScript = (file: string): boolean => file.endsWith(".tsx");',
  'export const isText = (file: string): boolean => file.endsWith(".txt");',
]);

const ownedLiteralsIn = Effect.fn(function* ownedLiteralsIn(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const tsconfig = yield* stringifyUnknown({
    compilerOptions: { strict: true, module: "nodenext", target: "esnext", noEmit: true },
    include: ["src"],
  });
  const manifest = yield* stringifyUnknown({ name: "@scope/fixture" });
  const root = yield* directoryWith({
    "package.json": manifest,
    "tsconfig.json": tsconfig,
    ...files,
  });
  yield* fixtures.commitAll(root);
  const problems = yield* checkRepository(root, [glossaryLiterals(GLOSSARIES)]);
  return pipe(
    problems,
    Arr.filter((problem) => problem.rule === "owned-literal"),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.message}`,
    ),
  );
});

layer(fixtureLayer)("glossary-literals", (it) => {
  it.effect("reports a value literal that equals a glossary value, outside the glossary", () =>
    Effect.gen(function* reportsCopies() {
      const found = yield* ownedLiteralsIn({
        "src/glossary.ts": GLOSSARY_SOURCE,
        "src/user.ts": USER_SOURCE,
      });

      expect(found).toStrictEqual([
        'src/user.ts:2 ".md" is MARKDOWN_EXTENSION of @scope/glossary. Import it instead of writing the literal.',
        'src/user.ts:7 ".tsx" is TEST_FILE_EXTENSIONS of @scope/glossary. Import it instead of writing the literal.',
      ]);
    }),
  );
});
