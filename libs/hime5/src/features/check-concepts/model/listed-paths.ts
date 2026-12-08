import type { Problem } from "@r_masseater/repo-kit/problem";
import { formatValues } from "@r_masseater/repo-kit/values";
import { Array as Arr, HashSet, Option, Record as Rec, String as Str, pipe } from "effect";

import { MINIMUM_NAMES, MISSING_ALLOWANCE, problemOf } from "./name-lists.ts";
import type { NameList } from "./name-lists.ts";
import type { RepositoryNames } from "./repository-names.ts";

/**
 * Leading negation marks and relative prefixes stripped before an entry is looked up as a path.
 * @hime5 hime5.listed-paths.path-prefix
 */
const PATH_PREFIX = /^(?:!|\.\/)+/u;

/**
 * Glob characters that mark an entry as a pattern rather than one path.
 * @hime5 hime5.listed-paths.glob
 */
const GLOB = /[*?{[]/u;

/**
 * File extension at the end of a path, which groups files of one kind.
 * @hime5 hime5.listed-paths.extension
 */
const EXTENSION = /\.[^./]+$/u;

/**
 * Path separator, also standing for the kind of directory entries.
 * @hime5 hime5.listed-paths.separator
 */
const SEPARATOR = "/";

/**
 * Directory name of the repository root, shown in words in a message.
 * @hime5 hime5.listed-paths.root
 */
const ROOT = ".";

/**
 * Resolves a list entry to a repository path, relative to the file or to the root, unless it is a
 * glob.
 */
const namedPath =
  (repository: RepositoryNames, file: string) =>
  (name: string): Option.Option<string> => {
    const bare = pipe(name, Str.replace(PATH_PREFIX, ""));
    if (GLOB.test(bare) || Str.isEmpty(bare)) {
      return Option.none();
    }
    const fromFile = repository.relative(repository.join(repository.dirname(file), bare));
    return pipe(
      [fromFile, bare],
      Arr.findFirst((path) => HashSet.has(repository.paths, path)),
    );
  };

/**
 * Classifies a path as a directory or by its extension, so siblings of one kind can be compared.
 */
const kindOf =
  (repository: RepositoryNames) =>
  (path: string): string => {
    if (HashSet.has(repository.directories, path)) {
      return SEPARATOR;
    }
    return pipe(
      path,
      Str.match(EXTENSION),
      Option.flatMap(Arr.head),
      Option.getOrElse(() => path),
    );
  };

/** Lists the entries of a path's directory that are of the same kind. */
const siblingsOf =
  (repository: RepositoryNames) =>
  (path: string): readonly string[] =>
    pipe(
      Rec.get(repository.entries, repository.dirname(path)),
      Option.getOrElse((): readonly string[] => []),
      Arr.filter((entry) => kindOf(repository)(entry) === kindOf(repository)(path)),
    );

/** Tells whether a group of paths covers nearly all entries of their kind in their directory. */
const coversDirectory =
  (repository: RepositoryNames) =>
  (group: readonly string[]): boolean =>
    pipe(
      Arr.head(group),
      Option.exists(
        (first) =>
          group.length >=
          Math.max(MINIMUM_NAMES, siblingsOf(repository)(first).length - MISSING_ALLOWANCE),
      ),
    );

/** Finds a directory whose entries of one kind a list spells out. */
const enumeratedDirectory =
  (repository: RepositoryNames) =>
  (paths: readonly string[]): Option.Option<string> =>
    pipe(
      paths,
      Arr.groupBy((path) => `${repository.dirname(path)}${SEPARATOR}${kindOf(repository)(path)}`),
      Rec.values,
      Arr.findFirst(coversDirectory(repository)),
      Option.flatMap(Arr.head),
      Option.map(repository.dirname),
    );

/** Names a directory for a message, calling the root by name. */
const directoryLabel = (directory: string): string => {
  if (directory === ROOT) {
    return "the repository root";
  }
  return directory;
};

/**
 * Reports a list that enumerates a directory's entries or the workspace packages, both of which can
 * be found instead.
 */
export const listedPathProblem =
  (repository: RepositoryNames) =>
  (list: NameList): Option.Option<Problem> => {
    const paths = pipe(list.names, Arr.map(namedPath(repository, list.site.file)), Arr.getSomes);
    const packages = pipe(
      list.names,
      Arr.filter((name) => HashSet.has(repository.packages, name)),
    );
    const directory = enumeratedDirectory(repository)(paths);
    if (Option.isSome(directory)) {
      return Option.some(
        problemOf({
          list,
          reason: `they enumerate the entries of ${directoryLabel(directory.value)}. Find them with a glob or derive them from the declaration that names them.`,
        }),
      );
    }
    if (packages.length >= MINIMUM_NAMES) {
      return Option.some(
        problemOf({
          list,
          reason: `${formatValues(packages)} are workspace packages. Derive them from the workspace manifests or from a property that each package declares.`,
        }),
      );
    }
    return Option.none();
  };
