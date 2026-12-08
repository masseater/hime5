import { Array as Arr, Boolean as Bool, Effect, String as Str, pipe } from "effect";

import { contentKey } from "#/pass-records.ts";
import { RepositoryFiles } from "#/repository-files.ts";

import { installedPackages, nearestManifestDirectory } from "./inputs.ts";

/**
 * Manifest whose version identifies a bundled check implementation.
 * @hime5 repo-kit.implementation.manifest-entry
 */
const MANIFEST_ENTRY = "package.json";

/**
 * Directory that holds the source of a check implementation run from its workspace.
 * @hime5 repo-kit.implementation.source-entry
 */
const SOURCE_ENTRY = "src";

/**
 * Layers every slice may import from, so their files belong to every check implementation.
 * @hime5 repo-kit.implementation.lower-layers
 */
const LOWER_LAYERS = ["entities", "shared"] as const;

/**
 * Separates the parts of a path.
 * @hime5 repo-kit.implementation.path-separator
 */
const PATH_SEPARATOR = "/";

/**
 * A bundled implementation carries its dependencies, so no installed package affects it.
 * @hime5 repo-kit.implementation.not-installed
 */
const NOT_INSTALLED: readonly string[] = [];

/** Lists every file under a directory as full paths. */
const walked = (directory: string): Effect.Effect<readonly string[], never, RepositoryFiles> =>
  Effect.gen(function* walkFrom() {
    const files = yield* RepositoryFiles;
    const found = yield* files.walkDirectory(directory);
    return pipe(
      found,
      Arr.map((file) => files.join(directory, file)),
    );
  });

/** Lists the source files a check implementation is built from: its slice and the lower layers. */
const sourceFiles = Effect.fn("sourceFiles")(function* sourceFiles(
  root: string,
  moduleDirectory: string,
) {
  const files = yield* RepositoryFiles;
  const source = files.join(root, SOURCE_ENTRY);
  const layers = pipe(
    LOWER_LAYERS,
    Arr.map((layer) => files.join(source, layer)),
  );
  const nested = yield* Effect.forEach([files.dirname(moduleDirectory), ...layers], walked, {
    concurrency: 1,
  });
  return Arr.flatten(nested);
});

/** Lists what a published bundle of a check consists of: its manifest and bundled files. */
const bundleParts = Effect.fn("bundleParts")(function* bundleParts(
  root: string,
  moduleDirectory: string,
) {
  const files = yield* RepositoryFiles;
  const bundled = yield* walked(moduleDirectory);
  return { listed: [files.join(root, MANIFEST_ENTRY), ...bundled], installed: NOT_INSTALLED };
});

/** Lists what a check run from source consists of: its files and the installed packages. */
const sourceParts = Effect.fn("sourceParts")(function* sourceParts(
  root: string,
  moduleDirectory: string,
) {
  const listed = yield* sourceFiles(root, moduleDirectory);
  const installed = yield* installedPackages(root, root);
  return { listed, installed };
});

/**
 * Collects the files and packages that make up the code of a check, so a change to it invalidates
 * cached results.
 * @internal
 */
export const implementationOf = Effect.fn("implementationOf")(function* implementationOf(
  moduleDirectory: string,
) {
  const files = yield* RepositoryFiles;
  const root = yield* nearestManifestDirectory(moduleDirectory);
  const fromSource = Str.startsWith(`${files.join(root, SOURCE_ENTRY)}${PATH_SEPARATOR}`)(
    moduleDirectory,
  );
  const parts = yield* Bool.match(fromSource, {
    onFalse: () => bundleParts(root, moduleDirectory),
    onTrue: () => sourceParts(root, moduleDirectory),
  });
  return {
    files: pipe(
      Arr.sort(parts.listed, Str.Order),
      Arr.map((file) => [files.relative(root, file), file] as const),
    ),
    installed: parts.installed,
  };
});

/** Hashes the code of a check, so cached results are dropped when the check itself changes. */
export const implementationFingerprint = Effect.fn("implementationFingerprint")(
  function* implementationFingerprint(moduleDirectory: string) {
    const implementation = yield* implementationOf(moduleDirectory);
    return yield* contentKey(implementation.installed, implementation.files);
  },
);
