import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { FixtureFiles, directoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Order, Record as Rec, Schema, Array as Arr, pipe } from "effect";

import { checkRepository } from "./check.ts";
import { CONCEPT_TAG_RULE } from "./concept-tags.ts";

/** Encodes any value as JSON text inside an effect. */
const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** Encodes a value as JSON text for fixture files. */
export const jsonOf = (value: unknown): Effect.Effect<string, Schema.SchemaError> =>
  stringifyUnknown(value);

/** Builds fixture package.json text that depends on the named packages. */
export const dependingOn = (
  ...names: readonly string[]
): Effect.Effect<string, Schema.SchemaError> =>
  stringifyUnknown({
    name: "fixture",
    dependencies: pipe(
      names,
      Arr.map((name) => [name, "1.0.0"] as const),
      Rec.fromEntries,
    ),
  });

/**
 * Default package.json and strict tsconfig.json every fixture repository starts from.
 * @hime5 hime5.test.findings.default-files
 */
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

/**
 * Creates a fixture directory with the default files and the given ones, linking the installed
 * effect package into it.
 */
const fixtureRepository = Effect.fn("fixtureRepository")(function* fixtureRepository(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const defaults = yield* defaultFiles;
  const root = yield* directoryWith({ ...defaults, ...files });
  yield* fixtures.symlink(
    repositoryFiles.resolve(import.meta.dirname, "..", "..", "..", "..", "node_modules", "effect"),
    repositoryFiles.join(root, "node_modules", "effect"),
  );
  return root;
});

/**
 * Commits a fixture repository, runs the concept checks and lists the kept problems as file, line
 * and rule.
 */
const findingsWhere = Effect.fn("findingsWhere")(function* findingsWhere(
  files: Readonly<Record<string, string>>,
  kept: (problem: Problem) => boolean,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const problems = yield* checkRepository(root);
  return pipe(
    problems,
    Arr.filter(kept),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/** Tells whether a problem reports a missing or wrong concept tag. */
const isConceptTag = (problem: Problem): boolean => problem.rule === CONCEPT_TAG_RULE;

/** Lists the problems of a fixture repository other than concept tag findings. */
export const findingsIn = (
  files: Readonly<Record<string, string>>,
): ReturnType<typeof findingsWhere> => findingsWhere(files, (problem) => !isConceptTag(problem));

/** Lists only the concept tag findings of a fixture repository. */
export const conceptTagFindingsIn = (
  files: Readonly<Record<string, string>>,
): ReturnType<typeof findingsWhere> => findingsWhere(files, isConceptTag);

/**
 * Lists the non-tag problems of a fixture repository before and after overwriting some of its
 * files.
 */
export const findingsAfterEdit = Effect.fn("findingsAfterEdit")(function* findingsAfterEdit(
  files: Readonly<Record<string, string>>,
  edits: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const describe = (problems: readonly Problem[]): readonly string[] =>
    pipe(
      problems,
      Arr.filter((problem) => !isConceptTag(problem)),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    );
  const before = yield* checkRepository(root);
  yield* Effect.forEach(
    Rec.toEntries(edits),
    ([file, source]) => fixtures.writeFile(repositoryFiles.join(root, file), source),
    { concurrency: 1 },
  );
  const after = yield* checkRepository(root);
  return [describe(before), describe(after)] as const;
});

/** An edit applied to a fixture repository between two check runs. */
export type Change = (root: string) => Effect.Effect<void, never, FixtureFiles | RepositoryFiles>;

/** Runs the checks and lists the files hime5 left in its concept cache directory. */
const cacheEntries = Effect.fn("cacheEntries")(function* cacheEntries(root: string) {
  const repositoryFiles = yield* RepositoryFiles;
  yield* checkRepository(root);
  return yield* repositoryFiles.readDirectory(
    repositoryFiles.join(root, "node_modules", ".cache", "hime5", "concepts"),
  );
});

/** Lists the names and contents of the concept cache files after checking a fixture repository. */
export const cacheContentsOf = Effect.fn("cacheContentsOf")(function* cacheContentsOf(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const names = yield* cacheEntries(root);
  const directory = repositoryFiles.join(root, "node_modules", ".cache", "hime5", "concepts");
  return yield* Effect.forEach(
    Arr.sort(names, Order.String),
    (name) =>
      repositoryFiles
        .readFile(repositoryFiles.join(directory, name))
        .pipe(Effect.map((text) => [name, text] as const)),
    { concurrency: 1 },
  );
});

/** Lists the concept cache files before and after a change to a fixture repository. */
export const cacheEntriesAfter = Effect.fn("cacheEntriesAfter")(function* cacheEntriesAfter(
  files: Readonly<Record<string, string>>,
  change: Change,
) {
  const fixtures = yield* FixtureFiles;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const before = yield* cacheEntries(root);
  yield* change(root);
  const after = yield* cacheEntries(root);
  return { before, after };
});
