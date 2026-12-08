import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { dependingOn, findingsIn, jsonOf } from "./findings.test.support.ts";

/**
 * Manifest of a fixture package typed by a CommonJS declaration file.
 * @hime5 hime5.test.library-export-assignment.remap-manifest
 */
const REMAP_MANIFEST = jsonOf({ name: "remap", types: "./index.d.cts" });

/**
 * Expects a library whose CommonJS export is a function declaration to be indexed without failing.
 * @hime5 hime5.test.library-export-assignment.reads-function-export
 */
const readsLibrariesThatExportAFunctionDeclaration = Effect.gen(
  function* readsLibrariesThatExportAFunctionDeclaration() {
    const remapManifest = yield* REMAP_MANIFEST;
    const packageJson = yield* dependingOn("remap");
    const findings = yield* findingsIn({
      "node_modules/remap/package.json": remapManifest,
      "node_modules/remap/index.d.cts":
        'export = function remap(mode: "loose" | "strict"): void;\n',
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import remap = require("remap");',
          'type Mode = "strict" | "loose";',
          "export const run = (mode: Mode): void => remap(mode);",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual(["src/a.ts:2 library-value-set"]);
  },
);

layer(fixtureLayer)("export assignments", (it) => {
  it.effect(
    "reads a library whose export= is a function declaration instead of an alias",
    () => readsLibrariesThatExportAFunctionDeclaration,
  );
});
