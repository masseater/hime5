import { problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { columnOf, lineOf, uniqueByReference } from "@r_masseater/repo-kit/syntax";
import { formatValues, isSubsetOf, valueKey } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";

import { spelledValueKeysIn } from "./const-values.ts";
import { librarySettled } from "./library-sites.ts";
import type { LibraryContext } from "./library-sites.ts";
import { NOTHING_SETTLED } from "./overlaps.ts";
import type { Comparison, Settled, SiteOutcome } from "./overlaps.ts";
import {
  ACROSS_PACKAGES,
  describeHolders,
  ownersBehind,
  taggedTypeHoldersOf,
} from "./owner-lookup.ts";
import type { HolderSummary, OwnerLookupContext } from "./owner-lookup.ts";
import type { Owner } from "./owners.ts";
import type { ValueSite } from "./sites.ts";

export interface ValueContext extends OwnerLookupContext, LibraryContext {}

/** @hime5 hime5.value-checks.minimum-set-size */
const MINIMUM_SET_SIZE = 2;

const settled = (found: Settled): SiteOutcome => ({ comparison: Option.none(), fallback: found });

const problemsOnly = (problems: readonly Problem[]): SiteOutcome =>
  settled({ problems, unowned: [] });

const selfOwnerOf = (context: ValueContext, site: ValueSite): Option.Option<Owner> =>
  pipe(site.declarationKey, Option.flatMap(context.ownerOfKey));

const comparedWithOwners = (
  site: ValueSite,
  { values, excludedKeys }: Omit<Comparison, "site">,
  fallback: Settled,
): SiteOutcome => {
  if (Option.isSome(site.distinctReason) || values.length < MINIMUM_SET_SIZE) {
    return settled(fallback);
  }
  return {
    comparison: Option.some({
      site: {
        file: site.node.getSourceFile().fileName,
        line: lineOf(site.node),
        column: columnOf(site.node),
        declarationKey: site.declarationKey,
        conceptId: site.conceptId,
      },
      values,
      excludedKeys,
    }),
    fallback,
  };
};

const holdersForDerivedSite = (
  context: ValueContext,
  site: ValueSite,
  owners: readonly Owner[],
): readonly HolderSummary[] => {
  if (Arr.isReadonlyArrayNonEmpty(owners)) {
    return owners;
  }
  return taggedTypeHoldersOf(context.checker)(site.sources);
};

const restatedLiteralProblems = (
  site: ValueSite,
  owners: readonly Owner[],
  holders: readonly HolderSummary[],
): readonly Problem[] => {
  if (Arr.isReadonlyArrayEmpty(owners)) {
    return [];
  }
  const held = pipe(
    holders,
    Arr.flatMap((holder) => holder.values),
  );
  const spelled = spelledValueKeysIn(site.node);
  const restated = pipe(
    site.values,
    Arr.filter((value) => spelled.has(valueKey(value)) && isSubsetOf([value], held)),
  );
  if (Arr.isReadonlyArrayEmpty(restated)) {
    return [];
  }
  const message = `The values ${formatValues(restated)} are owned by ${describeHolders(owners)}. Derive them from the owner instead of restating them as literals. ${ACROSS_PACKAGES}`;
  return [problemAt({ rule: "owner-value-set", message })(site.node)];
};

const addedValuesOf = (
  values: readonly Value[],
  holders: readonly HolderSummary[],
): readonly Value[] => {
  const held = pipe(
    holders,
    Arr.flatMap((holder) => holder.values),
  );
  return pipe(
    values,
    Arr.filter((value) => !isSubsetOf([value], held)),
  );
};

const derivedOutcome =
  (context: ValueContext) =>
  (site: ValueSite): SiteOutcome => {
    const owners = uniqueByReference(
      pipe(
        site.sources,
        Arr.flatMap((source) => ownersBehind(context)(source, [])),
      ),
    );
    const holders = holdersForDerivedSite(context, site, owners);
    const added = addedValuesOf(site.values, holders);
    if (Option.isSome(selfOwnerOf(context, site))) {
      const excludedKeys = pipe(
        owners,
        Arr.map((owner) => owner.key),
      );
      return comparedWithOwners(site, { values: added, excludedKeys }, NOTHING_SETTLED);
    }
    if (Arr.isReadonlyArrayNonEmpty(holders) && Arr.isReadonlyArrayNonEmpty(added)) {
      const message = `This set adds ${formatValues(added)} to ${describeHolders(holders)}. Add the values to the owner, or register the wider set as its own concept. ${ACROSS_PACKAGES}`;
      return problemsOnly([problemAt({ rule: "owner-extension", message })(site.node)]);
    }
    return problemsOnly(restatedLiteralProblems(site, owners, holders));
  };

const originalOutcome =
  (context: ValueContext) =>
  (site: ValueSite): SiteOutcome => {
    if (Option.isSome(site.distinctReason)) {
      return settled(NOTHING_SETTLED);
    }
    const fallback = Option.match(selfOwnerOf(context, site), {
      onNone: () => librarySettled(context, site),
      onSome: () => NOTHING_SETTLED,
    });
    return comparedWithOwners(site, { values: site.values, excludedKeys: [] }, fallback);
  };

export const siteOutcome =
  (context: ValueContext) =>
  (site: ValueSite): SiteOutcome => {
    if (Arr.isReadonlyArrayNonEmpty(site.sources)) {
      return derivedOutcome(context)(site);
    }
    return originalOutcome(context)(site);
  };
