import { sortProblems } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, pipe } from "effect";

import { duplicateProblems } from "./duplicates.ts";
import type { ProjectFacts } from "./facts.ts";
import { handWrittenNameProblems } from "./hand-lists.ts";
import { settleSites } from "./overlaps.ts";
import { combineOwnerScans } from "./owners.ts";
import { repositoryNamesOf } from "./repository-names.ts";
import type { RepositoryNames } from "./repository-names.ts";

const repositoryProblems =
  (repository: RepositoryNames) =>
  (facts: readonly ProjectFacts[]): readonly Problem[] => {
    const ownerScan = combineOwnerScans(
      pipe(
        facts,
        Arr.map((found) => found.ownerScan),
      ),
    );
    const settled = settleSites(
      ownerScan.owners,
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
      ...settled.problems,
      ...duplicateProblems(repository.relative)(settled.unowned),
      ...handWrittenNameProblems({ repository, literals })(settled.unowned),
    ]);
  };

export const repositoryProblemsAt = Effect.fn("repositoryProblemsAt")(
  function* repositoryProblemsAt(root: string, facts: readonly ProjectFacts[]) {
    const repository = yield* repositoryNamesOf(root);
    return repositoryProblems(repository)(facts);
  },
);
