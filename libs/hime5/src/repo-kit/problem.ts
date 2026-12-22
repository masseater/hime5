import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";

export {
  problemAt,
  problemAtPosition,
  problemsCodec,
  sortProblems,
} from "@r_masseater/repo-kit/problem";

/** @hime5 hime5.repo-kit.candidate-limit */
export const CANDIDATE_LIMIT = 3;

export type Problem = Parameters<typeof describeFinding>[0];

export type RuleName = Parameters<typeof problemAtPosition>[0];
