import type { Problem } from "@r_masseater/repo-kit/problem";
import { formatValues, isSubsetOf, sameValues } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import type { PackageScope } from "./duplicates.ts";
import { problemOf } from "./name-lists.ts";
import type { FileLiterals, NameList } from "./name-lists.ts";

/**
 * Factor by which a list must cover at least half of a larger list to count as a part of it.
 * @hime5 hime5.subset-lists.subset-share
 */
const SUBSET_SHARE = 2;

/** Modules each file imports, keyed by the file. */
type ImportIndex = Readonly<Record<string, readonly string[]>>;

/** Tells whether one package can import the other, being the same package or depending on it. */
const canImport = (importer: PackageScope, imported: PackageScope): boolean =>
  importer.name === imported.name || importer.dependencies.includes(imported.name);

/** Indexes the imports of every file with literals. */
const importIndexOf = (files: readonly FileLiterals[]): ImportIndex =>
  pipe(
    files,
    Arr.map((entry) => [entry.file, entry.imports] as const),
    Rec.fromEntries,
  );

/** Tells whether one file imports another. */
const imports =
  (index: ImportIndex) =>
  (importer: string, imported: string): boolean =>
    Rec.get(index, importer).pipe(Option.exists(Arr.contains(imported)));

/** Tells whether two files are the same or one imports the other. */
const connected =
  (index: ImportIndex) =>
  (left: string, right: string): boolean =>
    left === right || imports(index)(left, right) || imports(index)(right, left);

/** Tells whether another list in a connected module holds all of a list's names plus a few more. */
const isPartOf =
  (index: ImportIndex, list: NameList) =>
  (other: NameList): boolean =>
    other !== list &&
    canImport(list.site.scope, other.site.scope) &&
    connected(index)(list.site.file, other.site.file) &&
    isSubsetOf(list.names, other.names) &&
    list.names.length * SUBSET_SHARE >= other.names.length &&
    !sameValues(list.names, other.names);

/** Reports a list that is a part of another list, so it should be selected from that one. */
export const subsetListProblem = ({
  lists,
  literals,
  relative,
}: Readonly<{
  lists: readonly NameList[];
  literals: readonly FileLiterals[];
  relative: (file: string) => string;
}>): ((list: NameList) => Option.Option<Problem>) => {
  const index = importIndexOf(literals);
  return (list) =>
    pipe(
      lists,
      Arr.findFirst(isPartOf(index, list)),
      Option.map((other) =>
        problemOf({
          list,
          reason: `they are a part of ${formatValues(other.names)} at ${relative(other.site.file)}:${String(other.site.line)}. Name that list once and select from it with Extract or Exclude.`,
        }),
      ),
    );
};
