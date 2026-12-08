import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Effect, Option, Order, Schema, String as Str, pipe } from "effect";

import { readManifest, workspaceDependencies } from "#/package-dependencies.ts";
import { NODE_MODULES, RepositoryFiles } from "#/repository-files.ts";

import { packageDirectoryOf, parseConfig } from "./project.ts";
import type { Workspace } from "./project.ts";

/**
 * What a type check of one project depends on, so a cached result is reused only when none of it
 * changed.
 */
export interface ProjectInputs {
  readonly options: string;
  readonly files: readonly string[];
  readonly dependencies: readonly string[];
}

/**
 * Separates the parts of a repository path.
 * @hime5 repo-kit.project-inputs.separator
 */
const SEPARATOR = "/";

/**
 * Starts the name of a scoped package, whose directory holds a level of packages.
 * @hime5 repo-kit.project-inputs.scope-prefix
 */
const SCOPE_PREFIX = "@";

/**
 * Starts the names of entries in node_modules that are not packages.
 * @hime5 repo-kit.project-inputs.hidden-prefix
 */
const HIDDEN_PREFIX = ".";

/** Writes compiler options as JSON so they can be compared. */
const encodeOptions = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** Walks up from a directory to the closest one with a package manifest. */
export const nearestManifestDirectory = Effect.fn("nearestManifestDirectory")(
  function* nearestManifestDirectory(start: string) {
    const files = yield* RepositoryFiles;
    let directory = start;
    let parent = files.dirname(directory);
    while (
      parent !== directory &&
      !(yield* files.exists(files.join(directory, PACKAGE_JSON_FILE)))
    ) {
      directory = parent;
      parent = files.dirname(directory);
    }
    return directory;
  },
);

/** Lists the directories of the workspace packages a package depends on. */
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

/** Collects a package and every workspace package it depends on, directly or not. */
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

/** Tells whether a path lies under any of the given directories. */
const isUnder =
  (prefixes: readonly string[]) =>
  (file: string): boolean =>
    pipe(
      prefixes,
      Arr.some((prefix) => Str.startsWith(prefix)(file)),
    );

/** Lists the directory prefixes of a project and the workspaces it depends on. */
const closureOf = Effect.fn("closureOf")(function* closureOf(root: string, configPath: string) {
  const files = yield* RepositoryFiles;
  const directory = yield* packageDirectoryOf(root)(files.dirname(configPath));
  const directories = yield* workspaceClosure(directory);
  const prefixes = pipe(
    directories,
    Arr.map((found) => `${files.relative(root, found)}${SEPARATOR}`),
  );
  return { directories, prefixes };
});

/** Lists the package names under one node_modules entry, opening scopes. */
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

/** Lists the packages installed in a node_modules directory. */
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

/** Lists the installed packages of a directory with their versions. */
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

/** Lists the installed packages and versions of the root and the given workspaces. */
const dependencyVersions = Effect.fn("dependencyVersions")(function* dependencyVersions(
  root: string,
  directories: readonly string[],
) {
  const installed = yield* Effect.forEach(
    Arr.dedupe([root, ...directories]),
    (directory) => installedPackages(root, directory),
    { concurrency: 1 },
  );
  return Arr.sort(Arr.dedupe(Arr.flatten(installed)), Order.String);
});

/** The workspace and tracked files a project's inputs are drawn from. */
export interface InputScope {
  readonly workspace: Workspace;
  readonly listed: readonly string[];
}

/** Collects the options, files and installed packages a project's type check depends on. */
export const projectInputs =
  ({ workspace: { compiler, root }, listed }: InputScope) =>
  (configPath: string): Effect.Effect<Option.Option<ProjectInputs>, never, RepositoryFiles> =>
    Effect.gen(function* collectInputs() {
      const files = yield* RepositoryFiles;
      const parsed = parseConfig(compiler.api)(configPath);
      if (Option.isNone(parsed)) {
        return Option.none();
      }
      const closure = yield* closureOf(root, configPath);
      const dependencies = yield* dependencyVersions(root, closure.directories);
      const options = yield* encodeOptions(parsed.value.options).pipe(
        Effect.orElseSucceed(() => ""),
      );
      const sources = pipe(
        parsed.value.fileNames,
        Arr.map((fileName) => files.relative(root, fileName)),
      );
      const shared = pipe(listed, Arr.filter(isUnder(closure.prefixes)));
      return Option.some({
        options,
        files: Arr.sort(Arr.dedupe([...sources, ...shared]), Order.String),
        dependencies,
      });
    });
