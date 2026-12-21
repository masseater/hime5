import { sortProblems } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { duplicateProblems } from "./duplicates.ts";
import type { ProjectFacts } from "./facts.ts";
import { glossaryLiteralProblems } from "./glossary-literals.ts";
import { handWrittenNameProblems } from "./hand-lists.ts";
import { settleSites } from "./overlaps.ts";
import { ownedLiteralSiteProblems, ownersWithGlossary } from "./owned-literals.ts";
import type { GlossarySettings } from "./owned-literals.ts";
import { combineOwnerScans } from "./owners.ts";
import { repositoryNamesOf } from "./repository-names.ts";
import type { RepositoryNames } from "./repository-names.ts";

/** @hime5 hime5.repository-problems.options */
export type RepositoryOptions = GlossarySettings;

const repositoryProblems =
  (repository: RepositoryNames, options: RepositoryOptions) =>
  (facts: readonly ProjectFacts[]): readonly Problem[] => {
    const ownerScan = combineOwnerScans(
      pipe(
        facts,
        Arr.map((found) => found.ownerScan),
      ),
    );
    const owners = ownersWithGlossary(ownerScan, options);
    const settled = settleSites(
      owners,
      pipe(
        facts,
        Arr.flatMap((found) => found.sites),
      ),
    );
    const literals = pipe(
      facts,
      Arr.flatMap((found) => found.literals),
    );
    return sortProblems([
      ...ownerScan.problems,
      ...pipe(
        facts,
        Arr.flatMap((found) => found.problems),
      ),
      ...ownedLiteralSiteProblems({
        facts,
        owners,
        settings: options,
        settled: settled.problems,
      }),
      ...settled.problems,
      ...duplicateProblems(repository.relative)(settled.unowned),
      ...handWrittenNameProblems({ repository, literals })(settled.unowned),
    ]);
  };

export const repositoryProblemsAt = Effect.fn(function* repositoryProblemsAt(
  root: string,
  facts: readonly ProjectFacts[],
  options: RepositoryOptions = {},
) {
  const repository = yield* repositoryNamesOf(root);
  const glossaryProblems = yield* glossaryLiteralProblems(
    root,
    Option.fromUndefinedOr(options.glossary),
  );
  return sortProblems([...repositoryProblems(repository, options)(facts), ...glossaryProblems]);
});
