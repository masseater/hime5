import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { FixtureFiles, directoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { checkRepository } from "./check.ts";
import { CONCEPT_TAG_RULE } from "./concept-tags.ts";
import { similarShapes } from "./similar-shapes.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

export const jsonOf = (value: unknown): Effect.Effect<string, Schema.SchemaError> =>
  stringifyUnknown(value);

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

/** @hime5 hime5.test.findings.default-files */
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

const isConceptTag = (problem: Problem): boolean => problem.rule === CONCEPT_TAG_RULE;

export const findingsIn = (
  files: Readonly<Record<string, string>>,
): ReturnType<typeof findingsWhere> => findingsWhere(files, (problem) => !isConceptTag(problem));

export const conceptTagFindingsIn = (
  files: Readonly<Record<string, string>>,
): ReturnType<typeof findingsWhere> => findingsWhere(files, isConceptTag);

export const allFindingsIn = (
  files: Readonly<Record<string, string>>,
): ReturnType<typeof findingsWhere> => findingsWhere(files, () => true);

/** @hime5 hime5.test.findings.start */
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

export const similarPairsIn = Effect.fn("similarPairsIn")(function* similarPairsIn(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const lines = yield* similarShapes(root);
  return pipe(lines, Arr.map(stripPairDetail));
});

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

/** @hime5 hime5.test.findings.change */
export type Change = (root: string) => Effect.Effect<void, never, FixtureFiles | RepositoryFiles>;

const cacheEntries = Effect.fn("cacheEntries")(function* cacheEntries(root: string) {
  const repositoryFiles = yield* RepositoryFiles;
  yield* checkRepository(root);
  return yield* repositoryFiles.readDirectory(
    repositoryFiles.join(root, "node_modules", ".cache", "hime5", "concepts"),
  );
});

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
