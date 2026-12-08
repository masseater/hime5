import { layer } from "@effect/vitest";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { RepositoryFiles } from "#/repository-files.ts";
import { FixtureFiles, directoryWith, fixtureLayer } from "#/repository-fixtures.ts";

import { implementationFingerprint, implementationOf } from "./implementation.ts";

/** @hime5 repo-kit.test.implementation.slice-file Source file inside the feature slice whose fingerprint is taken. */
const SLICE_FILE = "src/features/owners/model/cache.ts";

/** @hime5 repo-kit.test.implementation.other-slice-file Source file in a sibling feature slice that must not affect the fingerprint. */
const OTHER_SLICE_FILE = "src/features/other/index.ts";

/** @hime5 repo-kit.test.implementation.package Fixture package with layered source directories and a published bundle. */
const PACKAGE = {
  "package.json": '{"name":"checker"}',
  "src/app/cli.ts": "",
  [SLICE_FILE]: "",
  "src/features/owners/index.ts": "",
  [OTHER_SLICE_FILE]: "",
  "src/entities/project/index.ts": "",
  "src/shared/lib/files.ts": "",
  "dist/cli.mjs": "",
};

/** @hime5 repo-kit.test.implementation.slice Path segments of the module directory whose implementation is fingerprinted. */
const SLICE = ["src", "features", "owners", "model"] as const;

const fingerprintedFrom = Effect.fn("fingerprintedFrom")(function* fingerprintedFrom(
  ...moduleDirectory: readonly string[]
) {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith(PACKAGE);
  const implementation = yield* implementationOf(files.join(root, ...moduleDirectory));
  return pipe(
    implementation.files,
    Arr.map(([name]) => name),
    Arr.filter(Str.includes(".")),
  );
});

/** @hime5 repo-kit.test.implementation.fingerprints-only-its-slice Checks that a module run from source covers only its own slice and the lower layers. */
const fingerprintsOnlyItsSliceAndLowerLayersFromSource = Effect.gen(
  function* fingerprintsOnlyItsSliceAndLowerLayersFromSource() {
    const names = yield* fingerprintedFrom(...SLICE);

    expect(names).toStrictEqual([
      "src/entities/project/index.ts",
      "src/features/owners/index.ts",
      SLICE_FILE,
      "src/shared/lib/files.ts",
    ]);
  },
);

/** @hime5 repo-kit.test.implementation.fingerprints-the-bundle Checks that a module run from the dist directory covers the bundle and the manifest. */
const fingerprintsTheBundleWhenPublished = Effect.gen(
  function* fingerprintsTheBundleWhenPublished() {
    const names = yield* fingerprintedFrom("dist");

    expect(names).toStrictEqual(["dist/cli.mjs", "package.json"]);
  },
);

const fingerprintAfterEditing = Effect.fn("fingerprintAfterEditing")(
  function* fingerprintAfterEditing(edited: string) {
    const files = yield* RepositoryFiles;
    const fixtures = yield* FixtureFiles;
    const root = yield* directoryWith(PACKAGE);
    const slice = files.join(root, ...SLICE);
    const before = yield* implementationFingerprint(slice);
    yield* fixtures.writeFile(files.join(root, edited), "export {};\n");
    const after = yield* implementationFingerprint(slice);
    return { before, after };
  },
);

/** @hime5 repo-kit.test.implementation.changes-when-the-slice-changes Checks that editing a file of the slice changes its fingerprint. */
const changesWhenTheSliceChanges = Effect.gen(function* changesWhenTheSliceChanges() {
  const { before, after } = yield* fingerprintAfterEditing(SLICE_FILE);

  expect(after).not.toBe(before);
});

/** @hime5 repo-kit.test.implementation.stays-when-another-slice-changes Checks that editing a sibling slice leaves the fingerprint unchanged. */
const staysWhenAnotherSliceChanges = Effect.gen(function* staysWhenAnotherSliceChanges() {
  const { before, after } = yield* fingerprintAfterEditing(OTHER_SLICE_FILE);

  expect(after).toBe(before);
});

layer(fixtureLayer)("implementation fingerprint", (it) => {
  it.effect(
    "lists only its slice and the lower layers when it runs from source",
    () => fingerprintsOnlyItsSliceAndLowerLayersFromSource,
  );

  it.effect(
    "lists the bundle when it runs from a published package",
    () => fingerprintsTheBundleWhenPublished,
  );

  it.effect("changes when a file of the slice changes", () => changesWhenTheSliceChanges);

  it.effect("stays the same when another slice changes", () => staysWhenAnotherSliceChanges);
});
