import { layer } from "@effect/vitest";
import { Effect, Array as Arr, pipe } from "effect";
import { expect } from "vite-plus/test";

import { directoryWith, fixtureLayer } from "#/repository-fixtures.ts";

import { manifestText } from "./manifest.test.support.ts";
import { dependencyEntries } from "./package-dependencies.ts";

/**
 * Minimal declaration file contents for the fake installed type packages.
 * @hime5 repo-kit.test.package-types.empty-declarations
 */
const EMPTY_DECLARATIONS = "export {};\n";

/**
 * Checks that an @types dependency is listed under the package it describes, unscoping names like
 * babel__core.
 * @hime5 repo-kit.test.package-types.names-types-packages
 */
const namesTypesPackagesByThePackageTheyDescribe = Effect.gen(
  function* namesTypesPackagesByThePackageTheyDescribe() {
    const manifest = yield* manifestText({
      devDependencies: { "@types/node": "26.0.0", "@types/babel__core": "7.0.0" },
    });
    const typesManifest = yield* manifestText({ types: "index.d.ts" });
    const packageDirectory = yield* directoryWith({
      "package.json": manifest,
      "node_modules/@types/node/package.json": typesManifest,
      "node_modules/@types/node/index.d.ts": EMPTY_DECLARATIONS,
      "node_modules/@types/babel__core/package.json": typesManifest,
      "node_modules/@types/babel__core/index.d.ts": EMPTY_DECLARATIONS,
    });
    const entries = yield* dependencyEntries(packageDirectory);

    expect(
      pipe(
        entries,
        Arr.map((entry) => entry.specifier),
      ),
    ).toStrictEqual(["@babel/core", "node"]);
  },
);

layer(fixtureLayer)("dependencyEntries for @types packages", (it) => {
  it.effect(
    "names @types packages by the package they describe",
    () => namesTypesPackagesByThePackageTheyDescribe,
  );
});
