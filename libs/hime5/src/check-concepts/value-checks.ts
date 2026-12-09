import { CANDIDATE_LIMIT, problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { describeLibraryType } from "@r_masseater/repo-kit/project";
import type { LibraryVocabulary, Project } from "@r_masseater/repo-kit/project";
import { importedModulesOf, uniqueByReference } from "@r_masseater/repo-kit/syntax";
import { formatValues, isSubsetOf, valueKey } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";

import { spelledValueKeysIn } from "./const-values.ts";
import type { Flow } from "./flows.ts";
import {
  describeHolders,
  ownedLiteralProblems,
  ownersBehind,
  taggedTypeHoldersOf,
} from "./owner-lookup.ts";
import type { HolderSummary, OwnerLookupContext } from "./owner-lookup.ts";
import type { Owner } from "./owners.ts";
import type { ValueSite } from "./sites.ts";

/** @hime5 hime5.value-checks.value-context */
export interface ValueContext extends OwnerLookupContext {
  readonly vocabularies: readonly LibraryVocabulary[];
  readonly flows: readonly Flow[];
}

/** @hime5 hime5.value-checks.site-verdict */
export interface SiteVerdict {
  readonly problems: readonly Problem[];
  readonly unowned: readonly ValueSite[];
}

/** @hime5 hime5.value-checks.overlap-query */
interface OverlapQuery {
  readonly context: ValueContext;
  readonly site: ValueSite;
  readonly values: readonly Value[];
  readonly excludedKeys: ReadonlySet<string>;
}

/** @hime5 hime5.value-checks.nothing-hidden */
const NOTHING_HIDDEN = 0;

/** @hime5 hime5.value-checks.minimum-set-size */
const MINIMUM_SET_SIZE = 2;

const verdict = (problems: readonly Problem[], unowned: readonly ValueSite[]): SiteVerdict => ({
  problems,
  unowned,
});

const selfOwnerOf = (context: ValueContext, site: ValueSite): Option.Option<Owner> =>
  site.declarationKey.pipe(
    Option.flatMap((key) => Arr.findFirst(context.owners, (owner) => owner.key === key)),
  );

const hasStringValue = (values: readonly Value[]): boolean =>
  pipe(
    values,
    Arr.some((value) => typeof value === "string"),
  );

const candidateOwnersFor = ({ context, site, excludedKeys }: OverlapQuery): readonly Owner[] =>
  pipe(
    context.owners,
    Arr.filter(
      (owner) =>
        !excludedKeys.has(owner.key) &&
        !Option.contains(site.declarationKey, owner.key) &&
        !Option.contains(site.conceptId, owner.conceptId) &&
        !(
          Option.isSome(site.conceptId) &&
          Option.isSome(Option.fromUndefinedOr(owner.distinctReason))
        ),
    ),
  );

const isBlockingSubset = (site: ValueSite, values: readonly Value[], owner: Owner): boolean => {
  const sameFile = owner.file === site.node.getSourceFile().fileName;
  return (
    isSubsetOf(values, owner.values) &&
    (hasStringValue(values) || (Option.isNone(site.conceptId) && sameFile))
  );
};

const isBlockingExtension = (site: ValueSite, values: readonly Value[], owner: Owner): boolean => {
  const sameFile = owner.file === site.node.getSourceFile().fileName;
  return (
    !isSubsetOf(values, owner.values) &&
    isSubsetOf(owner.values, values) &&
    (hasStringValue(owner.values) || (Option.isNone(site.conceptId) && sameFile))
  );
};

const extensionProblemOf = (
  site: ValueSite,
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
  const message = `This set adds ${formatValues(added)} to ${describeHolders(extended)}. Derive from the owner or extend the owner instead of restating its values.`;
  return problemAt({ rule: "owner-extension", message })(site.node);
};

const subsetOrExtensionProblem = (
  site: ValueSite,
  values: readonly Value[],
  candidates: readonly Owner[],
): Option.Option<Problem> => {
  const subsetOrEqual = pipe(
    candidates,
    Arr.filter((owner) => isBlockingSubset(site, values, owner)),
  );
  if (Arr.isReadonlyArrayNonEmpty(subsetOrEqual)) {
    const message = `The values ${formatValues(values)} are owned by ${describeHolders(subsetOrEqual)}. Derive this set from the owner instead of restating it.`;
    return Option.some(problemAt({ rule: "owner-value-set", message })(site.node));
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

const rawOverlapProblems = (query: OverlapQuery): readonly Problem[] => {
  if (Option.isSome(query.site.distinctReason) || query.values.length < MINIMUM_SET_SIZE) {
    return [];
  }
  return Option.toArray(
    subsetOrExtensionProblem(query.site, query.values, candidateOwnersFor(query)),
  );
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
  const message = `The values ${formatValues(restated)} are owned by ${describeHolders(owners)}. Derive them from the owner instead of restating them as literals.`;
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

const derivedVerdict =
  (context: ValueContext) =>
  (site: ValueSite): SiteVerdict => {
    const owners = uniqueByReference(
      pipe(
        site.sources,
        Arr.flatMap((source) => ownersBehind(context)(source, [])),
      ),
    );
    const holders = holdersForDerivedSite(context, site, owners);
    const added = addedValuesOf(site.values, holders);
    if (Option.isSome(selfOwnerOf(context, site))) {
      const excludedKeys = new Set(
        pipe(
          owners,
          Arr.map((owner) => owner.key),
        ),
      );
      return verdict(rawOverlapProblems({ context, site, values: added, excludedKeys }), []);
    }
    if (Arr.isReadonlyArrayNonEmpty(holders) && Arr.isReadonlyArrayNonEmpty(added)) {
      const message = `This set adds ${formatValues(added)} to ${describeHolders(holders)}. Add the values to the owner, or register the wider set as its own concept.`;
      return verdict([problemAt({ rule: "owner-extension", message })(site.node)], []);
    }
    return verdict(restatedLiteralProblems(site, owners, holders), []);
  };

const libraryCandidates =
  (context: ValueContext) =>
  (site: ValueSite): readonly string[] => {
    const flowing = Arr.dedupe(
      pipe(
        context.flows,
        Arr.filter((flow) => flow.site.node === site.node),
        Arr.map((flow) => flow.target),
      ),
    );
    if (Arr.isReadonlyArrayNonEmpty(flowing)) {
      return flowing;
    }
    if (!hasStringValue(site.values)) {
      return [];
    }
    const imported = importedModulesOf(site.node.getSourceFile());
    return Arr.dedupe(
      pipe(
        context.vocabularies,
        Arr.filter((library) => imported.includes(library.specifier)),
        Arr.filter((library) => isSubsetOf(site.values, library.vocabulary.values)),
        Arr.map((library) => describeLibraryType(library)),
      ),
    );
  };

const listCandidates = (candidates: readonly string[]): string => {
  const shown = pipe(Arr.take(candidates, CANDIDATE_LIMIT), Arr.join(", "));
  const hidden = candidates.length - CANDIDATE_LIMIT;
  if (hidden > NOTHING_HIDDEN) {
    return `${shown} and ${String(hidden)} more`;
  }
  return shown;
};

const libraryVerdict = (context: ValueContext, site: ValueSite): SiteVerdict => {
  const candidates = libraryCandidates(context)(site);
  if (Arr.isReadonlyArrayNonEmpty(candidates)) {
    const message = `The values ${formatValues(site.values)} restate a dependency type: ${listCandidates(candidates)}. Derive this set from the library type.`;
    return verdict([problemAt({ rule: "library-value-set", message })(site.node)], []);
  }
  return verdict([], [site]);
};

const originalVerdict =
  (context: ValueContext) =>
  (site: ValueSite): SiteVerdict => {
    if (Option.isSome(site.distinctReason)) {
      return verdict([], []);
    }
    const problems = rawOverlapProblems({
      context,
      site,
      values: site.values,
      excludedKeys: new Set(),
    });
    if (Arr.isReadonlyArrayNonEmpty(problems)) {
      return verdict(problems, []);
    }
    if (Option.isSome(selfOwnerOf(context, site))) {
      return verdict([], []);
    }
    return libraryVerdict(context, site);
  };

export const siteVerdict =
  (context: ValueContext) =>
  (site: ValueSite): SiteVerdict => {
    if (Arr.isReadonlyArrayNonEmpty(site.sources)) {
      return derivedVerdict(context)(site);
    }
    return originalVerdict(context)(site);
  };

export const checkOwnedLiterals =
  (context: OwnerLookupContext) =>
  (sourceFile: Project["sourceFiles"][number]): readonly Problem[] =>
    ownedLiteralProblems(context)(sourceFile, []);
