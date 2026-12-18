import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { formatValues, isSubsetOf, valueKey } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import { hasStringValue } from "./duplicates.ts";
import type { UnownedSite } from "./duplicates.ts";
import { ACROSS_PACKAGES, describeHolders } from "./owner-lookup.ts";
import type { Owner } from "./owners.ts";

/** @hime5 hime5.overlaps.site-place */
export interface SitePlace {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly declarationKey: Option.Option<string>;
  readonly conceptId: Option.Option<string>;
}

/** @hime5 hime5.overlaps.settled */
export interface Settled {
  readonly problems: readonly Problem[];
  readonly unowned: readonly UnownedSite[];
}

/** @hime5 hime5.overlaps.comparison */
export interface Comparison {
  readonly site: SitePlace;
  readonly values: readonly Value[];
  readonly excludedKeys: readonly string[];
}

/** @hime5 hime5.overlaps.site-outcome */
export interface SiteOutcome {
  readonly comparison: Option.Option<Comparison>;
  readonly fallback: Settled;
}

/** @hime5 hime5.overlaps.nothing-settled */
export const NOTHING_SETTLED: Settled = { problems: [], unowned: [] };

const isBuiltFrom =
  (site: SitePlace) =>
  (owner: Owner): boolean =>
    Option.exists(site.declarationKey, (key) => (owner.derivedFrom ?? []).includes(key));

const isCandidateFor =
  (comparison: Comparison) =>
  (owner: Owner): boolean =>
    !comparison.excludedKeys.includes(owner.key) &&
    !Option.contains(comparison.site.declarationKey, owner.key) &&
    !isBuiltFrom(comparison.site)(owner) &&
    !Option.contains(comparison.site.conceptId, owner.conceptId) &&
    !(
      Option.isSome(comparison.site.conceptId) &&
      Option.isSome(Option.fromUndefinedOr(owner.distinctReason))
    );

const isBlockingSubset = (site: SitePlace, values: readonly Value[], owner: Owner): boolean =>
  isSubsetOf(values, owner.values) &&
  (hasStringValue(values) || (Option.isNone(site.conceptId) && owner.file === site.file));

const isBlockingExtension = (site: SitePlace, values: readonly Value[], owner: Owner): boolean =>
  !isSubsetOf(values, owner.values) &&
  isSubsetOf(owner.values, values) &&
  (hasStringValue(owner.values) || (Option.isNone(site.conceptId) && owner.file === site.file));

const extensionProblemOf = (
  site: SitePlace,
  values: readonly Value[],
  extended: readonly Owner[],
): Problem => {
  const held = pipe(
    extended,
    Arr.flatMap((owner) => owner.values),
  );
  const added = pipe(
    values,
    Arr.filter((value) => !isSubsetOf([value], held)),
  );
  return problemAtPosition("owner-extension")(
    site.file,
    site,
    `This set adds ${formatValues(added)} to ${describeHolders(extended)}. Derive from the owner or extend the owner instead of restating its values. ${ACROSS_PACKAGES}`,
  );
};

const overlapProblemOf =
  (candidates: readonly Owner[]) =>
  ({ site, values }: Comparison): Option.Option<Problem> => {
    const subsetOrEqual = pipe(
      candidates,
      Arr.filter((owner) => isBlockingSubset(site, values, owner)),
    );
    if (Arr.isReadonlyArrayNonEmpty(subsetOrEqual)) {
      return Option.some(
        problemAtPosition("owner-value-set")(
          site.file,
          site,
          `The values ${formatValues(values)} are owned by ${describeHolders(subsetOrEqual)}. Derive this set from the owner instead of restating it. ${ACROSS_PACKAGES}`,
        ),
      );
    }
    const extended = pipe(
      candidates,
      Arr.filter((owner) => isBlockingExtension(site, values, owner)),
    );
    if (Arr.isReadonlyArrayNonEmpty(extended)) {
      return Option.some(extensionProblemOf(site, values, extended));
    }
    return Option.none();
  };

/** @hime5 hime5.overlaps.owners-by-value */
type OwnersByValue = Readonly<Record<string, ReadonlySet<Owner>>>;

const ownersByValueOf = (owners: readonly Owner[]): OwnersByValue =>
  pipe(
    owners,
    Arr.flatMap((owner) =>
      pipe(
        owner.values,
        Arr.map((value) => [valueKey(value), owner] as const),
      ),
    ),
    Arr.groupBy(([key]) => key),
    Rec.map((entries) =>
      pipe(
        entries,
        Arr.map(([, owner]) => owner),
        (found) => new Set(found),
      ),
    ),
  );

const candidatesFor =
  (owners: readonly Owner[], ownersByValue: OwnersByValue) =>
  (comparison: Comparison): readonly Owner[] => {
    const sharing = new Set(
      pipe(
        comparison.values,
        Arr.flatMap((value) =>
          pipe(
            Rec.get(ownersByValue, valueKey(value)),
            Option.match({ onNone: (): readonly Owner[] => [], onSome: (found) => [...found] }),
          ),
        ),
      ),
    );
    return pipe(
      owners,
      Arr.filter(
        (owner) =>
          (sharing.has(owner) || Arr.isReadonlyArrayEmpty(owner.values)) &&
          isCandidateFor(comparison)(owner),
      ),
    );
  };

const settledBy =
  (owners: readonly Owner[], ownersByValue: OwnersByValue) =>
  (outcome: SiteOutcome): Settled =>
    pipe(
      outcome.comparison,
      Option.flatMap((comparison) =>
        overlapProblemOf(candidatesFor(owners, ownersByValue)(comparison))(comparison),
      ),
      Option.match({
        onNone: () => outcome.fallback,
        onSome: (problem): Settled => ({ problems: [problem], unowned: [] }),
      }),
    );

export const settleSites = (
  owners: readonly Owner[],
  outcomes: readonly SiteOutcome[],
): Settled => {
  const ownersByValue = ownersByValueOf(owners);
  const settled = pipe(outcomes, Arr.map(settledBy(owners, ownersByValue)));
  return {
    problems: pipe(
      settled,
      Arr.flatMap((found) => found.problems),
    ),
    unowned: pipe(
      settled,
      Arr.flatMap((found) => found.unowned),
    ),
  };
};
