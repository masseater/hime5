import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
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
  Number as Num,
  Order,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { expect } from "vite-plus/test";

import type { Problem } from "#/types.ts";

import {
  CONCEPT_TAG_CASES,
  DEFAULT_FILES,
  EDIT_CASES,
  MESSAGE_CASES,
  RULE_CASES,
  TAG_CASES,
} from "./judgement.test.fixture.ts";
import type { JudgementCase, TextCase } from "./judgement.test.fixture.ts";
import { readRepository } from "./reading.ts";

type Fix = NonNullable<Problem["fix"]>;

/** @hime5 hime5.test.judgement.text-start */
const TEXT_START = 0;

const repositoryOf = Effect.fn(function* repositoryOf(files: Readonly<Record<string, string>>) {
  const fixtures = yield* FixtureFiles;
  const root = yield* directoryWith({ ...DEFAULT_FILES, ...files });
  yield* fixtures.commitAll(root);
  return root;
});

const problemsIn = Effect.fn(function* problemsIn(files: Readonly<Record<string, string>>) {
  const root = yield* repositoryOf(files);
  const { problems } = yield* readRepository(root);
  return problems;
});

const placeOf = ({ file, line, rule }: Problem): string => `${file}:${String(line)} ${rule}`;

const messageOf = (problem: Problem): string => `${placeOf(problem)} ${problem.message}`;

const besidesConceptTags = (
  problems: readonly Problem[],
  shown: (problem: Problem) => string,
): readonly string[] =>
  pipe(
    problems,
    Arr.filter(({ rule }) => rule !== "concept-tag"),
    Arr.map(shown),
  );

const reportsRules = Effect.fn(function* reportsRules({ files, expected }: JudgementCase) {
  const problems = yield* problemsIn(files);

  expect(besidesConceptTags(problems, placeOf)).toStrictEqual(expected);
});

const reportsMessages = Effect.fn(function* reportsMessages({ files, expected }: JudgementCase) {
  const problems = yield* problemsIn(files);

  expect(besidesConceptTags(problems, messageOf)).toStrictEqual(expected);
});

const reportsEveryRule = Effect.fn(function* reportsEveryRule({ files, expected }: JudgementCase) {
  const problems = yield* problemsIn(files);

  expect(pipe(problems, Arr.map(placeOf))).toStrictEqual(expected);
});

const byStart = Order.mapInput(Num.Order, ({ start }: Fix) => start);

const withFixes = (text: string, fixes: readonly Fix[]): string => {
  const parts: string[] = [];
  let from = TEXT_START;
  for (const fix of pipe(fixes, Arr.sortBy(byStart))) {
    parts.push(pipe(text, Str.slice(from, fix.start)), fix.text);
    from = fix.end;
  }
  return Arr.join([...parts, pipe(text, Str.slice(from))], "");
};

const fixesIn = (problems: readonly Problem[], file: string): readonly Fix[] =>
  pipe(
    problems,
    Arr.filter((problem) => problem.file === file),
    Arr.map(({ fix }) => fix),
    Arr.filter(Predicate.isNotNullish),
  );

const fixesTexts = Effect.fn(function* fixesTexts({ files, expected }: TextCase) {
  const problems = yield* problemsIn(files);
  const fixed = pipe(
    expected,
    Rec.map((_text, file) => withFixes(files[file] ?? "", fixesIn(problems, file))),
  );

  expect(fixed).toStrictEqual(expected);
});

/** @hime5 hime5.test.judgement.escapes-values */
const escapesValues = Effect.gen(function* escapesValues() {
  const problems = yield* problemsIn({
    "src/marks.ts": String.raw`/** @hime5 text.marks */
export const MARKS = ['a"b', "c\nd"] as const;
`,
    "src/copy.ts": String.raw`export const copy = ['a"b', "c\nd"] as const;
`,
  });
  const messages = besidesConceptTags(problems, messageOf);

  expect(messages[TEXT_START]).toContain(
    String.raw`The values "a\"b" | "c\nd" are owned by text.marks`,
  );
});

/** @hime5 hime5.test.judgement.reads-linked-once */
const readsLinkedOnce = Effect.gen(function* readsLinkedOnce() {
  const files = yield* FileSystem.FileSystem;
  const root = yield* repositoryOf({
    "src/limits.ts": 'export const SIDES = ["left", "right"] as const;\n',
  });
  yield* files.symlink("limits.ts", `${root}/src/linked.ts`);
  const { problems } = yield* readRepository(root);

  expect(pipe(problems, Arr.map(placeOf))).toStrictEqual(["src/limits.ts:1 concept-tag"]);
});

/** @hime5 hime5.test.judgement.reads-unlisted-target */
const readsUnlistedTarget = Effect.gen(function* readsUnlistedTarget() {
  const files = yield* FileSystem.FileSystem;
  const root = yield* repositoryOf({
    ".gitignore": "kept/\n",
    "kept/limits.ts": 'export const SIDES = ["left", "right"] as const;\n',
  });
  yield* files.makeDirectory(`${root}/src`, { recursive: true });
  yield* files.symlink("../kept/limits.ts", `${root}/src/linked.ts`);
  yield* files.symlink("../kept/limits.ts", `${root}/src/linked-again.ts`);
  const { problems } = yield* readRepository(root);

  expect(pipe(problems, Arr.map(placeOf))).toStrictEqual(["src/linked-again.ts:1 concept-tag"]);
});

/** @hime5 hime5.test.judgement.fails-outside-git */
const failsOutsideGit = Effect.gen(function* failsOutsideGit() {
  const root = yield* directoryWith(DEFAULT_FILES);
  const failure = yield* readRepository(root).pipe(Effect.flip);

  expect(failure.message).toContain("not a git repository");
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer), { excludeTestServices: true })(
  "judgement",
  (it) => {
    it.effect.each(RULE_CASES)("judges $name", reportsRules);

    it.effect.each(MESSAGE_CASES)("names $name", reportsMessages);

    it.effect.each(CONCEPT_TAG_CASES)("asks for the tags of $name", reportsEveryRule);

    it.effect.each(EDIT_CASES)("removes $name", fixesTexts);

    it.effect.each(TAG_CASES)("writes $name", fixesTexts);

    it.effect("writes the quotes and line breaks of a value with escapes", () => escapesValues);

    it.effect("reads a source file once beside a link to it", () => readsLinkedOnce);

    it.effect(
      "reads a source file that git leaves out once through its links",
      () => readsUnlistedTarget,
    );

    it.effect("fails where git lists no files", () => failsOutsideGit);
  },
);
