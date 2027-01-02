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

import { GIVEN_CASES } from "./givers.test.fixture.ts";
import { DEFAULT_FILES } from "./judgement.test.fixture.ts";
import type { JudgementCase } from "./judgement.test.fixture.ts";
import { readRepository } from "./reading.ts";
import { TYPE_ARGUMENT_CASES, TYPE_PART_CASES } from "./type-arguments.test.fixture.ts";

const repositoryOf = Effect.fn(function* repositoryOf(files: Readonly<Record<string, string>>) {
  const fixtures = yield* FixtureFiles;
  const root = yield* directoryWith({ ...DEFAULT_FILES, ...files });
  yield* fixtures.commitAll(root);
  return root;
});

const placeOf = ({ file, line, rule }: Problem): string => `${file}:${String(line)} ${rule}`;

const problemsIn = Effect.fn(function* problemsIn(files: Readonly<Record<string, string>>) {
  const root = yield* repositoryOf(files);
  const { problems } = yield* readRepository(root);
  return problems;
});

const reportsPlaces = Effect.fn(function* reportsPlaces({ files, expected }: JudgementCase) {
  const problems = yield* problemsIn(files);

  expect(pipe(problems, Arr.map(placeOf))).toStrictEqual(expected);
});

const reportsOwners = Effect.fn(function* reportsOwners({ files, expected }: JudgementCase) {
  const problems = yield* problemsIn(files);
  const messages = pipe(
    problems,
    Arr.map((problem) => `${placeOf(problem)} ${problem.message}`),
  );

  expect(messages).toStrictEqual(expected);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer), { excludeTestServices: true })(
  "givers",
  (it) => {
    it.effect.each(GIVEN_CASES)("judges $name", reportsPlaces);

    it.effect.each(TYPE_ARGUMENT_CASES)("follows the type argument through $name", reportsPlaces);

    it.effect.each(TYPE_PART_CASES)("names the owner behind $name", reportsOwners);
  },
);
