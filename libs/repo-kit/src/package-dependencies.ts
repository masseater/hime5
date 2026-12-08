import {
  PACKAGE_JSON_FILE,
  ROOT_SUBPATH,
  SUBPATH_PREFIX,
  exportEntriesOf,
  importSpecifierOf,
} from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { findPackageJson } from "@r_masseater/node-repo/kestrion/node";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Predicate,
  String as Str,
  Record as Rec,
  pipe,
} from "effect";

import { RepositoryFiles, NODE_MODULES } from "#/repository-files.ts";

export interface DependencyEntry {
  readonly packageName: string;
  readonly specifier: string;
  readonly declarationsPath: string;
}

/** @hime5 repo-kit.package-dependencies.workspace-protocol Prefix of a version range that links a workspace package. */
const WORKSPACE_PROTOCOL = "workspace:";

/** @hime5 repo-kit.package-dependencies.wildcard Marks a subpath export pattern, which has no single entry to read. */
const WILDCARD = "*";

/** @hime5 repo-kit.package-dependencies.types-condition Export condition that points at declaration files. */
const TYPES_CONDITION = "types";

/** @hime5 repo-kit.package-dependencies.types-scope Scope of DefinitelyTyped packages, which type another package. */
const TYPES_SCOPE = "@types/";

/** @hime5 repo-kit.package-dependencies.types-scope-separator Stands for the slash of a scoped package in a DefinitelyTyped package name. */
const TYPES_SCOPE_SEPARATOR = "__";

/** @hime5 repo-kit.package-dependencies.condition-depth-limit Deepest nesting of export conditions followed, to stop on malformed manifests. */
const CONDITION_DEPTH_LIMIT = 8;

/** @hime5 repo-kit.package-dependencies.root-depth Nesting level of the top of an export entry. */
const ROOT_DEPTH = 0;

/** @hime5 repo-kit.package-dependencies.depth-step Nesting added by each level of export conditions. */
const DEPTH_STEP = 1;

/** @hime5 repo-kit.package-dependencies.declarations-suffix Recognizes files that carry types: declarations or TypeScript sources. */
const DECLARATIONS_SUFFIX = /\.d\.[cm]?ts$|\.[cm]?tsx?$/u;

/** @hime5 repo-kit.package-dependencies.script-suffix Recognizes a built script, whose declaration file sits beside it. */
const SCRIPT_SUFFIX = /\.(?<module>[cm]?)js$/u;

export const readManifest = Effect.fn("readManifest")(function* readManifest(directory: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  return pipe(text, Option.flatMap(decodePackageJson));
});

export const installedManifest = Effect.fn("installedManifest")(function* installedManifest(
  name: string,
  base: string,
) {
  const files = yield* RepositoryFiles;
  return yield* pipe(
    findPackageJson(name, base),
    Option.match({
      onNone: () => Effect.succeed(Option.none<PackageJson>()),
      onSome: (file) => readManifest(files.dirname(file)),
    }),
  );
});

const conditionsOf = (held: unknown): readonly (readonly [string, unknown])[] => {
  if (!Predicate.isObject(held)) {
    return [];
  }
  return Rec.toEntries(held);
};

const typesConditionIn = (held: unknown, depth: number): Option.Option<string> => {
  if (depth > CONDITION_DEPTH_LIMIT) {
    return Option.none();
  }
  const entries = conditionsOf(held);
  const declared = Arr.findFirst(entries, ([condition, target]) =>
    Option.liftPredicate(
      target,
      (candidate) => condition === TYPES_CONDITION && Predicate.isString(candidate),
    ),
  ).pipe(Option.filter(Predicate.isString));
  return Option.orElse(declared, () =>
    Arr.findFirst(entries, ([, nested]) => typesConditionIn(nested, depth + DEPTH_STEP)),
  );
};

const anyConditionIn = (held: unknown, depth: number): Option.Option<string> => {
  if (Predicate.isString(held)) {
    return Option.some(held);
  }
  if (depth > CONDITION_DEPTH_LIMIT) {
    return Option.none();
  }
  return Arr.findFirst(conditionsOf(held), ([, nested]) =>
    anyConditionIn(nested, depth + DEPTH_STEP),
  );
};

const targetPathsOf = (target: unknown): readonly string[] =>
  Arr.getSomes([typesConditionIn(target, ROOT_DEPTH), anyConditionIn(target, ROOT_DEPTH)]);

const isDeclaredSubpath = ([subpath]: readonly [string, unknown]): boolean =>
  (subpath === ROOT_SUBPATH || Str.startsWith(SUBPATH_PREFIX)(subpath)) &&
  !Str.includes(WILDCARD)(subpath);

const declarationsCandidateFor = (entryPath: string): Option.Option<string> => {
  if (DECLARATIONS_SUFFIX.test(entryPath)) {
    return Option.some(entryPath);
  }
  if (!SCRIPT_SUFFIX.test(entryPath)) {
    return Option.none();
  }
  return Option.some(Str.replace(SCRIPT_SUFFIX, ".d.$<module>ts")(entryPath));
};

const firstDeclarationsAmong = Effect.fn("firstDeclarationsAmong")(function* firstDeclarations(
  directory: string,
  entryPaths: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const candidates = Arr.getSomes(
    pipe(
      entryPaths,
      Arr.map((entryPath) => declarationsCandidateFor(entryPath)),
    ),
  );
  const existing = yield* Effect.filter(
    pipe(
      candidates,
      Arr.map((candidate) => files.join(directory, candidate)),
    ),
    (candidate) => files.exists(candidate),
  );
  return yield* Option.match(Arr.head(existing), {
    onNone: (): Effect.Effect<Option.Option<string>> => Effect.succeedNone,
    onSome: (candidate) => files.realPath(candidate).pipe(Effect.asSome),
  });
});

const importNameOf = (packageName: string): string => {
  if (!Str.startsWith(TYPES_SCOPE)(packageName)) {
    return packageName;
  }
  const unscoped = Str.slice(TYPES_SCOPE.length)(packageName);
  if (!Str.includes(TYPES_SCOPE_SEPARATOR)(unscoped)) {
    return unscoped;
  }
  return `@${Str.replace(TYPES_SCOPE_SEPARATOR, "/")(unscoped)}`;
};

const rootEntryPaths = (manifest: PackageJson): readonly string[] =>
  Arr.getSomes([
    Option.fromUndefinedOr(manifest.types),
    Option.fromUndefinedOr(manifest.typings),
    Option.fromUndefinedOr(manifest.main),
  ]);

const subpathEntriesOf = Effect.fn("subpathEntriesOf")(function* subpathEntriesOf(
  packageName: string,
  directory: string,
  manifest: PackageJson,
) {
  const found = yield* Effect.forEach(
    pipe(exportEntriesOf(manifest.exports), Arr.filter(isDeclaredSubpath)),
    ([subpath, target]) =>
      firstDeclarationsAmong(directory, targetPathsOf(target)).pipe(
        Effect.map(
          Option.map((declarationsPath) => ({
            packageName,
            specifier: importSpecifierOf(importNameOf(packageName), subpath),
            declarationsPath,
          })),
        ),
      ),
    { concurrency: 1 },
  );
  return Arr.getSomes(found);
});

const entriesOfDependency = Effect.fn("entriesOfDependency")(function* entriesOfDependency(
  packageName: string,
  directory: string,
) {
  const manifest = yield* readManifest(directory);
  if (Option.isNone(manifest)) {
    return [];
  }
  const subpathEntries = yield* subpathEntriesOf(packageName, directory, manifest.value);
  const rootSpecifier = importSpecifierOf(importNameOf(packageName), ROOT_SUBPATH);
  if (
    pipe(
      subpathEntries,
      Arr.some((entry) => entry.specifier === rootSpecifier),
    )
  ) {
    return subpathEntries;
  }
  const rootDeclarations = yield* firstDeclarationsAmong(directory, rootEntryPaths(manifest.value));
  const rootEntries = rootDeclarations.pipe(
    Option.map((declarationsPath) => ({ packageName, specifier: rootSpecifier, declarationsPath })),
    Option.toArray,
  );
  return [...rootEntries, ...subpathEntries];
});

const isWorkspaceRange = Str.startsWith(WORKSPACE_PROTOCOL);

const namesWhere = (
  keep: (range: string) => boolean,
  declared: Readonly<Record<string, string>>,
): readonly string[] =>
  pipe(
    Rec.toEntries(declared),
    Arr.filter(([, range]) => keep(range)),
    Arr.map(([packageName]) => packageName),
  );

const declaredDependencies = (manifest: PackageJson): readonly string[] =>
  namesWhere((range) => !isWorkspaceRange(range), {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.peerDependencies,
  });

export const workspaceDependencies = (manifest: PackageJson): readonly string[] =>
  namesWhere(isWorkspaceRange, { ...manifest.dependencies, ...manifest.devDependencies });

const entryOrder = Order.mapInput(Order.String, (entry: DependencyEntry) => entry.specifier);

export const dependencyEntries = Effect.fn("dependencyEntries")(function* dependencyEntries(
  packageDirectory: string,
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(packageDirectory);
  if (Option.isNone(manifest)) {
    return [];
  }
  const entries = yield* Effect.forEach(
    declaredDependencies(manifest.value),
    (packageName) =>
      entriesOfDependency(packageName, files.join(packageDirectory, NODE_MODULES, packageName)),
    { concurrency: 1 },
  );
  return Arr.sort(
    Arr.dedupeWith(entries.flat(), (left, right) => left.specifier === right.specifier),
    entryOrder,
  );
});
