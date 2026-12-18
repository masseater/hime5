import { findPackageJSON } from "node:module";

import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { readManifest, workspaceDependencies } from "#/package-dependencies.ts";
import { NODE_MODULES, RepositoryFiles } from "#/repository-files.ts";

/** @hime5 repo-kit.project-inputs.separator */
const SEPARATOR = "/";

/** @hime5 repo-kit.project-inputs.scope-prefix */
const SCOPE_PREFIX = "@";

/** @hime5 repo-kit.project-inputs.hidden-prefix */
const HIDDEN_PREFIX = ".";

export const manifestDirectoryOf = Effect.fn("manifestDirectoryOf")(function* manifestDirectoryOf(
  file: string,
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* Effect.fromNullishOr(findPackageJSON(file, file)).pipe(
    Effect.mapError(() => `no package.json above ${file}`),
    Effect.orDie,
  );
  return files.dirname(manifest);
});

const dependenciesOf = Effect.fn("dependenciesOf")(function* dependenciesOf(directory: string) {
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(directory);
  const names = Option.match(manifest, {
    onNone: (): readonly string[] => [],
    onSome: workspaceDependencies,
  });
  return yield* Effect.forEach(
    names,
    (name) => files.realPath(files.join(directory, NODE_MODULES, name)),
    {
      concurrency: 1,
    },
  );
});

export const workspaceClosure = Effect.fn("workspaceClosure")(function* workspaceClosure(
  start: string,
) {
  const seen = new Set([start]);
  const queue = [start];
  for (const directory of queue) {
    const next = yield* dependenciesOf(directory);
    for (const dependency of next) {
      if (!seen.has(dependency)) {
        seen.add(dependency);
        queue.push(dependency);
      }
    }
  }
  return [...seen];
});

const scopedNames =
  (modules: string) =>
  (name: string): Effect.Effect<readonly string[], never, RepositoryFiles> =>
    Effect.gen(function* listScope() {
      const files = yield* RepositoryFiles;
      if (!Str.startsWith(SCOPE_PREFIX)(name)) {
        return [name];
      }
      const scoped = yield* files.readDirectory(files.join(modules, name));
      return pipe(
        scoped,
        Arr.map((entry) => `${name}${SEPARATOR}${entry}`),
      );
    });

const installedNames = Effect.fn("installedNames")(function* installedNames(modules: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.readDirectory(modules);
  const nested = yield* pipe(
    listed,
    Arr.filter((name) => !Str.startsWith(HIDDEN_PREFIX)(name)),
    (items) => Effect.forEach(items, scopedNames(modules), { concurrency: 1 }),
  );
  return Arr.flatten(nested);
});

export const installedPackages = Effect.fn("installedPackages")(function* installedPackages(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const modules = files.join(directory, NODE_MODULES);
  const names = yield* installedNames(modules);
  return yield* Effect.forEach(
    names,
    (name) =>
      files
        .realPath(files.join(modules, name))
        .pipe(Effect.map((found) => files.relative(root, found))),
    { concurrency: 1 },
  );
});
