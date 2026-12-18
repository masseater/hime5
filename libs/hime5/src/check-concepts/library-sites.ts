import { CANDIDATE_LIMIT, problemAt } from "@r_masseater/repo-kit/problem";
import { describeLibraryType } from "@r_masseater/repo-kit/project";
import type { LibraryVocabulary } from "@r_masseater/repo-kit/project";
import { importedModulesOf } from "@r_masseater/repo-kit/syntax";
import { formatValues, isSubsetOf } from "@r_masseater/repo-kit/values";
import { Array as Arr, pipe } from "effect";

import { hasStringValue, unownedSiteOf } from "./duplicates.ts";
import type { Flow } from "./flows.ts";
import type { Settled } from "./overlaps.ts";
import type { ValueSite } from "./sites.ts";

/** @hime5 hime5.library-sites.library-context */
export interface LibraryContext {
  readonly vocabularies: readonly LibraryVocabulary[];
  readonly flows: readonly Flow[];
}

/** @hime5 hime5.library-sites.nothing-hidden */
const NOTHING_HIDDEN = 0;

const libraryCandidates =
  (context: LibraryContext) =>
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
  const shown = pipe(candidates, Arr.take(CANDIDATE_LIMIT), Arr.join(", "));
  const hidden = candidates.length - CANDIDATE_LIMIT;
  if (hidden > NOTHING_HIDDEN) {
    return `${shown} and ${String(hidden)} more`;
  }
  return shown;
};

export const librarySettled = (context: LibraryContext, site: ValueSite): Settled => {
  const candidates = libraryCandidates(context)(site);
  if (Arr.isReadonlyArrayNonEmpty(candidates)) {
    const message = `The values ${formatValues(site.values)} restate a dependency type: ${listCandidates(candidates)}. Derive this set from the library type.`;
    return {
      problems: [problemAt({ rule: "library-value-set", message })(site.node)],
      unowned: [],
    };
  }
  return { problems: [], unowned: [unownedSiteOf(site)] };
};
