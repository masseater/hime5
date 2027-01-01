import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import type { Problem } from "#/types.ts";

import { COPY_CASES, TAG_MESSAGE_CASES } from "./copies.test.fixture.ts";
import { ADVICE_CASES, GIVEN_CASES } from "./givers.test.fixture.ts";
import { DEFAULT_FILES } from "./judgement.test.fixture.ts";
import type { JudgementCase } from "./judgement.test.fixture.ts";
import { readRepository } from "./reading.ts";

const repositoryOf = Effect.fn(function* repositoryOf(files: Readonly<Record<string, string>>) {
  const fixtures = yield* FixtureFiles;
  const root = yield* directoryWith({ ...DEFAULT_FILES, ...files });
  yield* fixtures.commitAll(root);
  return root;
});

const messageOf = ({ file, line, rule, message }: Problem): string =>
  `${file}:${String(line)} ${rule} ${message}`;

const placeOf = ({ file, line, rule }: Problem): string => `${file}:${String(line)} ${rule}`;

const reportsEveryPlace = Effect.fn(function* reportsEveryPlace({
  files,
  expected,
}: JudgementCase) {
  const root = yield* repositoryOf(files);
  const { problems } = yield* readRepository(root);

  expect(pipe(problems, Arr.map(placeOf))).toStrictEqual(expected);
});

const reportsEveryMessage = Effect.fn(function* reportsEveryMessage({
  files,
  expected,
}: JudgementCase) {
  const root = yield* repositoryOf(files);
  const { problems } = yield* readRepository(root);

  expect(pipe(problems, Arr.map(messageOf))).toStrictEqual(expected);
});

/** @hime5 hime5.test.copies.names-shared-constants */
const namesSharedConstants = Effect.gen(function* namesSharedConstants() {
  const root = yield* repositoryOf({
    "package.json": '{"name":"fixture","dependencies":{"words":"1.0.0"}}',
    "src/a.ts": `import { join } from "./manifest.json";
/** @hime5 a.manifest */ export const MANIFEST = "manifest.json";
export const near = (name: string): boolean => name === "manifest.json";
export const section = { dependencies: "dependencies" };
export const checked = (given: "manifest.json" | "lock.json"): boolean => given === "manifest.json";
export type Typed = Record<"manifest.json", string>;
export const longer = "./manifest.json";

export const lock = (root: string): string => root + "lock.json";
export const raw = String.raw\`manifest.json\`;
export const held = ({ "manifest.json": manifest }: Typed): string => manifest;
/** @hime5 a.own */
export const OWN: "manifest.json" = "manifest.json";
export const untagged = "manifest.json" satisfies "manifest.json";
`,
    "src/a.test.ts": `export const expected = "manifest.json";
`,
    "packages/words/package.json": '{"name":"words"}',
    "packages/words/tsconfig.json": DEFAULT_FILES["tsconfig.json"] ?? "",
    "packages/words/src/index.ts": `/** @hime5 words.manifest */
export const MANIFEST_FILE = "manifest.json";
`,
  });
  const { problems } = yield* readRepository(root, {
    words: { MANIFEST_FILE: "manifest.json", "SECTION.runtime": "dependencies" },
    terms: { MANIFEST: "manifest.json", LOCK_FILE: "lock.json" },
  });

  expect(pipe(problems, Arr.map(messageOf))).toStrictEqual([
    "src/a.test.ts:1 concept-tag expected holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
    'src/a.ts:2 shared-literal "manifest.json" is MANIFEST_FILE of words. Import it instead of writing the text.',
    'src/a.ts:3 shared-literal "manifest.json" is MANIFEST_FILE of words. Import it instead of writing the text.',
    "src/a.ts:4 concept-tag section holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
    'src/a.ts:4 shared-literal "dependencies" is SECTION.runtime of words. Import it instead of writing the text.',
    "src/a.ts:6 concept-tag Typed is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
    "src/a.ts:7 concept-tag longer holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
    'src/a.ts:9 shared-literal "lock.json" is LOCK_FILE of terms. Import it instead of writing the text. Add terms to the package.json that is nearest to this file first.',
    "src/a.ts:10 concept-tag raw holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
    'src/a.ts:13 shared-literal "manifest.json" is MANIFEST_FILE of words. Import it instead of writing the text.',
    'src/a.ts:14 shared-literal "manifest.json" is MANIFEST_FILE of words. Import it instead of writing the text.',
  ]);
});

/** @hime5 hime5.test.copies.leaves-out-broken-files */
const leavesOutBrokenFiles = Effect.gen(function* leavesOutBrokenFiles() {
  const source = yield* repositoryOf({
    "src/a.ts": `export const first = (): void => {

export const LIMIT = 3;
`,
  });
  const config = yield* repositoryOf({
    "src/a.ts": "export const first = (): void => {};\n",
    "tsconfig.json": '{"extends":"./none.json","include":["src"]}',
  });
  const readings = yield* Effect.forEach(
    [source, config],
    (root) =>
      readRepository(root).pipe(
        Effect.map(({ unread, faults }) => ({
          unread,
          faults: pipe(faults, Arr.map(Str.replace(root, ""))),
        })),
      ),
    { concurrency: "unbounded" },
  );

  expect(readings).toStrictEqual([
    { unread: ["src/a.ts"], faults: ["src/a.ts:4 does not parse: '}' expected."] },
    {
      unread: ["src/a.ts"],
      faults: ["tsconfig.json cannot be read: Cannot read file '/none.json'."],
    },
  ]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer), { excludeTestServices: true })(
  "copies",
  (it) => {
    it.effect.each(COPY_CASES)("stops $name", reportsEveryMessage);

    it.effect.each(TAG_MESSAGE_CASES)("says how to tag $name", reportsEveryMessage);

    it.effect.each(GIVEN_CASES)("judges $name", reportsEveryPlace);

    it.effect.each(ADVICE_CASES)("gives advice on $name", reportsEveryMessage);

    it.effect(
      "leaves out a source or a tsconfig.json that does not parse",
      () => leavesOutBrokenFiles,
    );

    it.effect("stops the texts that the given packages name", () => namesSharedConstants);
  },
);
