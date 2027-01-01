import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import type { Problem } from "#/types.ts";

import { DEFAULT_FILES } from "./judgement.test.fixture.ts";
import type { JudgementCase } from "./judgement.test.fixture.ts";
import {
  LIBRARY_MESSAGE_CASES,
  LIBRARY_RULE_CASES,
  TWO_COPIES,
} from "./library-owners.test.fixture.ts";
import { OWNER_EVERY_CASES, OWNER_MESSAGE_CASES, OWNER_RULE_CASES } from "./owners.test.fixture.ts";
import { readRepository } from "./reading.ts";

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

const problemsIn = Effect.fn(function* problemsIn(files: Readonly<Record<string, string>>) {
  const root = yield* repositoryOf(files);
  const { problems } = yield* readRepository(root);
  return problems;
});

const placeOf = ({ file, line, rule }: Problem): string => `${file}:${String(line)} ${rule}`;

const messageOf = (problem: Problem): string => `${placeOf(problem)} ${problem.message}`;

const reportsRules = Effect.fn(function* reportsRules({ files, expected }: JudgementCase) {
  const problems = yield* problemsIn(files);
  const places = pipe(
    problems,
    Arr.filter(({ rule }) => rule !== "concept-tag"),
    Arr.map(placeOf),
  );

  expect(places).toStrictEqual(expected);
});

const reportsEveryRule = Effect.fn(function* reportsEveryRule({ files, expected }: JudgementCase) {
  const problems = yield* problemsIn(files);

  expect(pipe(problems, Arr.map(placeOf))).toStrictEqual(expected);
});

const reportsMessages = Effect.fn(function* reportsMessages({ files, expected }: JudgementCase) {
  const problems = yield* problemsIn(files);

  expect(pipe(problems, Arr.map(messageOf))).toStrictEqual(expected);
});

/** @hime5 hime5.test.owners.reads-both-copies */
const readsBothCopies = Effect.gen(function* readsBothCopies() {
  const root = yield* repositoryOf(TWO_COPIES);
  const { concepts } = yield* readRepository(root);

  expect(
    pipe(
      concepts,
      Arr.filter((concept) => concept.upstream),
      Arr.map((concept) => concept.file),
    ),
  ).toStrictEqual([
    expect.stringContaining("node_modules/palette/colors/index.d.ts"),
    expect.stringContaining("node_modules/painter/node_modules/palette/colors/index.d.ts"),
  ]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("owners", (it) => {
  it.effect.each(OWNER_RULE_CASES)("$name", reportsRules);

  it.effect.each(OWNER_EVERY_CASES)("$name", reportsEveryRule);

  it.effect.each(OWNER_MESSAGE_CASES)("$name", reportsMessages);

  it.effect.each(LIBRARY_RULE_CASES)("$name", reportsRules);

  it.effect.each(LIBRARY_MESSAGE_CASES)("$name", reportsMessages);

  it.effect(
    "reads both copies of a package that importers reach at different paths",
    () => readsBothCopies,
  );
});
