import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";

export {
  problemAt,
  problemAtPosition,
  problemsCodec,
  sortProblems,
} from "@r_masseater/repo-kit/problem";

/** @hime5 hime5.repo-kit.candidate-limit */
export const CANDIDATE_LIMIT = 3;

type DescribedProblem = Parameters<typeof describeFinding>[0];

/** @hime5 hime5.repo-kit.problem */
export interface Problem extends DescribedProblem {
  readonly fix?: { readonly range: readonly [number, number]; readonly text: string };
}

export type RuleName = Parameters<typeof problemAtPosition>[0];
