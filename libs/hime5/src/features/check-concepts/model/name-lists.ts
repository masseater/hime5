import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { formatValues } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, Predicate, pipe } from "effect";

import type { PackageScope, UnownedSite } from "./duplicates.ts";
import type { FileFacts } from "./free-literals.ts";

/**
 * Rule every finding about a list of names written by hand is reported under.
 * @hime5 hime5.name-lists.rule
 */
const RULE: RuleName = "hand-written-names";

/**
 * Fewest entries a list needs before it counts as an enumeration worth reporting.
 * @hime5 hime5.name-lists.minimum-names
 */
export const MINIMUM_NAMES = 2;

/**
 * How many expected entries a list may leave out and still count as enumerating the whole set.
 * @hime5 hime5.name-lists.missing-allowance
 */
export const MISSING_ALLOWANCE = 1;

/**
 * Path pattern of test files, which spell the values they pin, so their hand-written lists and
 * owned literals are never reported.
 * @hime5 hime5.name-lists.test-file
 */
export const TEST_FILE = /\.test(?:\.[\w-]+)?\.[cm]?tsx?$/u;

/** Literal facts of one file together with the package it belongs to. */
export interface FileLiterals extends FileFacts {
  readonly scope: PackageScope;
}

/** An unowned value set made only of strings, read as a list of names. */
export interface NameList {
  readonly site: UnownedSite;
  readonly names: readonly string[];
}

/**
 * Reads an unowned site as a list of names when it lies outside tests, has enough entries and holds
 * only strings.
 */
export const nameListOf = (site: UnownedSite): Option.Option<NameList> => {
  if (TEST_FILE.test(site.file) || site.values.length < MINIMUM_NAMES) {
    return Option.none();
  }
  const names = pipe(site.values, Arr.filter(Predicate.isString));
  return Option.liftPredicate({ site, names }, (list) => list.names.length === site.values.length);
};

/** Number of a list's names that must match a known set for the list to count as enumerating it. */
export const mostNamesOf = (list: NameList): number =>
  Math.max(MINIMUM_NAMES, list.names.length - MISSING_ALLOWANCE);

/** Location, names and explanation of a hand-written list to report. */
export interface Listed {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly names: readonly string[];
  readonly reason: string;
}

/** Builds the problem for a hand-written list, stating why its names should come from elsewhere. */
export const listedProblem = ({ file, line, column, names, reason }: Listed): Problem => ({
  file,
  line,
  column,
  rule: RULE,
  message: `The names ${formatValues(names)} are listed by hand, but ${reason}`,
});

/** Builds the problem for a name list at the location of its site. */
export const problemOf = ({
  list,
  reason,
}: Readonly<{ list: NameList; reason: string }>): Problem =>
  listedProblem({
    file: list.site.file,
    line: list.site.line,
    column: list.site.column,
    names: list.names,
    reason,
  });
