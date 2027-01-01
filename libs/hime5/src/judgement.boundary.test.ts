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
  Layer,
  Number as Num,
  Option,
  Order,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { expect } from "vite-plus/test";

import { answerOf } from "#/native.ts";
import { readRepository } from "#/reading.ts";
import type { Problem } from "#/types.ts";

import {
  CONCEPT_TAG_CASES,
  DEFAULT_FILES,
  EDIT_CASES,
  MESSAGE_CASES,
  REPORT_CASES,
  RULE_CASES,
  TAG_CASES,
} from "./judgement.test.fixture.ts";
import type { JudgementCase, OutputCase, TextCase } from "./judgement.test.fixture.ts";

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

const textsIn = Effect.fn(function* textsIn(root: string, names: readonly string[]) {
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

const tagsTexts = Effect.fn(function* tagsTexts({ files, expected }: TextCase) {
  const root = yield* repositoryOf(files);
  const first = yield* answerOf((native) => native.tag(root));
  const { output, ...texts } = expected;
  const opening = `${String(output)}\n\nNext, `;
  const written = yield* textsIn(root, Rec.keys(texts));
  const second = yield* answerOf((native) => native.tag(root));

  expect(pipe(first, Str.startsWith(opening))).toBe(true);
  expect(written).toStrictEqual(texts);
  expect(second).toContain("Tagged 0 declaration(s) in 0 file(s).");
});

const printsReport = Effect.fn(function* printsReport({ files, expected }: OutputCase) {
  const root = yield* repositoryOf(files);
  const printed = yield* answerOf((native) => native.report(root, false));

  expect(printed).toBe(expected);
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

    it.effect.each(TAG_CASES)("tags $name", tagsTexts);

    it.effect.each(REPORT_CASES)("lists $name", printsReport);

    it.effect("writes the quotes and line breaks of a value with escapes", () => escapesValues);

    it.effect("fails where git lists no files", () => failsOutsideGit);
  },
);
