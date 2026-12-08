import type { Problem } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, pipe } from "effect";

import type { Analysis } from "./cache.ts";
import { duplicateProblems } from "./duplicates.ts";
import { handWrittenNameProblems } from "./hand-lists.ts";
import { repositoryNamesOf } from "./repository-names.ts";
import type { RepositoryNames } from "./repository-names.ts";

/**
 * Combines the per-project problems with the duplicate and hand-written name findings that need the
 * whole repository.
 */
const repositoryProblems =
  (repository: RepositoryNames) =>
  (analyses: readonly Analysis[]): readonly Problem[] => {
    const unowned = pipe(
      analyses,
      Arr.flatMap((analysis) => analysis.unowned),
    );
    const literals = pipe(
      analyses,
      Arr.flatMap((analysis) => analysis.literals),
    );
    return [
      ...pipe(
        analyses,
        Arr.flatMap((analysis) => analysis.problems),
      ),
      ...duplicateProblems(repository.relative)(unowned),
      ...handWrittenNameProblems({ repository, literals })(unowned),
    ];
  };

/** Reads the names of the repository at a root and finds the problems of its analyses. */
export const repositoryProblemsAt = Effect.fn("repositoryProblemsAt")(
  function* repositoryProblemsAt(root: string, analyses: readonly Analysis[]) {
    const repository = yield* repositoryNamesOf(root);
    return repositoryProblems(repository)(analyses);
  },
);
