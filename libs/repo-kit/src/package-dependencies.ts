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

/** @hime5 repo-kit.package-dependencies.dependency-entry */
export interface DependencyEntry {
  readonly packageName: string;
  readonly specifier: string;
  readonly declarationsPath: string;
}

/** @hime5 repo-kit.package-dependencies.workspace-protocol */
const WORKSPACE_PROTOCOL = "workspace:";

/** @hime5 repo-kit.package-dependencies.wildcard */
const WILDCARD = "*";

/** @hime5 repo-kit.package-dependencies.types-condition */
const TYPES_CONDITION = "types";

/** @hime5 repo-kit.package-dependencies.types-scope */
const TYPES_SCOPE = "@types/";

/** @hime5 repo-kit.package-dependencies.types-scope-separator */
const TYPES_SCOPE_SEPARATOR = "__";

/** @hime5 repo-kit.package-dependencies.condition-depth-limit */
const CONDITION_DEPTH_LIMIT = 8;

/** @hime5 repo-kit.package-dependencies.root-depth */
const ROOT_DEPTH = 0;

/** @hime5 repo-kit.package-dependencies.depth-step */
const DEPTH_STEP = 1;

/** @hime5 repo-kit.package-dependencies.declarations-suffixes */
const DECLARATIONS_SUFFIXES: readonly string[] = [
  ".d.ts",
  ".d.mts",
  ".d.cts",
  ".ts",
  ".tsx",
  ".mts",
  ".mtsx",
  ".cts",
  ".ctsx",
];

/** @hime5 repo-kit.package-dependencies.script-suffixes */
const SCRIPT_SUFFIXES: readonly (readonly [string, string])[] = [
  [".js", ".d.ts"],
  [".mjs", ".d.mts"],
  [".cjs", ".d.cts"],
];

/** @hime5 repo-kit.package-dependencies.start */
const START = 0;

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
  if (
    pipe(
      DECLARATIONS_SUFFIXES,
      Arr.some((suffix) => Str.endsWith(suffix)(entryPath)),
    )
  ) {
    return Option.some(entryPath);
  }
  return pipe(
    SCRIPT_SUFFIXES,
    Arr.findFirst(([suffix]) => Str.endsWith(suffix)(entryPath)),
    Option.map(
      ([suffix, declaration]) =>
        `${Str.slice(START, entryPath.length - suffix.length)(entryPath)}${declaration}`,
    ),
  );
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
