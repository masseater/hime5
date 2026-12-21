import { layer } from "@effect/vitest";
import { linter } from "@r_masseater/hime5";
import type { Hime5Settings } from "@r_masseater/hime5";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Schema, pipe } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vite-plus/test";

import { recommended } from "#/index.ts";

const stringify = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5-rules.test.glossary.package-name */
const GLOSSARY = "@acme/glossary";

/** @hime5 hime5-rules.test.glossary.with-glossary */
const WITH_GLOSSARY: Hime5Settings = { extends: [recommended()], glossary: GLOSSARY };

/** @hime5 hime5-rules.test.glossary.tsconfig */
const tsconfig = stringify({
  compilerOptions: {
    strict: true,
    module: "nodenext",
    moduleResolution: "nodenext",
    target: "esnext",
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
  },
  include: ["src"],
});

const checked = Effect.fn(function* checked(
  files: Readonly<Record<string, string>>,
  settings: Hime5Settings,
) {
  const fixtures = yield* FixtureFiles;
  const config = yield* tsconfig;
  const root = yield* directoryWith({ "tsconfig.json": config, ...files });
  yield* fixtures.commitAll(root);
  const outcome = yield* TestClock.withLive(
    linter.check({
      key: "hime5",
      root,
      configFiles: [],
      settings,
      arguments: [],
    }),
  );
  return pipe(
    outcome.findings,
    Arr.map((finding) => `${finding.file}:${String(finding.line)} ${finding.rule}`),
  );
});

/** @hime5 hime5-rules.test.glossary.takes-the-setting */
const takesTheGlossarySetting = Effect.gen(function* takesTheGlossarySetting() {
  const published = {
    "package.json": yield* stringify({ name: "@acme/app", dependencies: { [GLOSSARY]: "1.0.0" } }),
    [`node_modules/${GLOSSARY}/package.json`]: yield* stringify({
      name: GLOSSARY,
      types: "./index.d.ts",
    }),
    [`node_modules/${GLOSSARY}/index.d.ts`]:
      '/** @hime5 acme.files.skill */\nexport declare const SKILL_FILE = "SKILL.md";\n',
    "src/index.ts": 'export const isSkill = (name: string): boolean => name === "SKILL.md";\n',
  };

  const without = yield* checked(published, recommended());
  const withGlossary = yield* checked(published, WITH_GLOSSARY);

  expect(without).toStrictEqual([]);
  expect(withGlossary).toStrictEqual(["src/index.ts:1 concepts/owned-literal"]);
});

/** @hime5 hime5-rules.test.glossary.keeps-the-glossary-literal */
const keepsTheGlossaryToLiterals = Effect.gen(function* keepsTheGlossaryToLiterals() {
  const glossary = {
    "package.json": yield* stringify({ name: GLOSSARY }),
    "src/index.ts": pipe(
      [
        "/** @hime5 acme.files.skill */",
        'export const SKILL_FILE = "SKILL.md";',
        "export const length = (name: string): number => name.length;",
        "",
      ],
      Arr.join("\n"),
    ),
  };

  const without = yield* checked(glossary, recommended());
  const withGlossary = yield* checked(glossary, WITH_GLOSSARY);

  expect(without).toStrictEqual([]);
  expect(withGlossary).toStrictEqual(["src/index.ts:3 concepts/glossary-literal-only"]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("glossary setting", (it) => {
  it.effect("reaches the owned-literal rule", () => takesTheGlossarySetting);

  it.effect("reaches the glossary-literal-only rule", () => keepsTheGlossaryToLiterals);
});
