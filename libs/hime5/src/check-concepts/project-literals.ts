import type { Node } from "@r_masseater/repo-kit/compiler";
import type { IndexedProject } from "@r_masseater/repo-kit/project";

import type { RawDistinctCandidate } from "./distinct-candidates.ts";
import { fileFactsIn } from "./free-literals.ts";
import type { FileFacts } from "./free-literals.ts";
import { literalSitesOf } from "./literal-sites.ts";
import type { LiteralSite } from "./literal-sites.ts";

/** @hime5 hime5.project-literals.project-literals */
export interface ProjectLiterals {
  readonly literals: readonly FileFacts[];
  readonly literalSites: readonly LiteralSite[];
}

/** @hime5 hime5.project-literals.literal-inputs */
export interface LiteralInputs {
  readonly excluded: readonly Node[];
  readonly setNodes: readonly Node[];
  readonly distinctRanges: readonly RawDistinctCandidate[];
}

export const projectLiteralsOf = (
  project: IndexedProject,
  { excluded, setNodes, distinctRanges }: LiteralInputs,
): ProjectLiterals => ({
  literals: fileFactsIn(project.checker)(project.sourceFiles, excluded),
  literalSites: literalSitesOf(distinctRanges, setNodes)(project),
});
