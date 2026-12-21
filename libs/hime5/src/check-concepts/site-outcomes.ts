import type { IndexedProject } from "@r_masseater/repo-kit/project";
import { Array as Arr, Option, pipe } from "effect";

import { flowsIn } from "./flows.ts";
import type { SiteOutcome } from "./overlaps.ts";
import type { OwnerLookupContext } from "./owner-lookup.ts";
import { sitesIn } from "./sites.ts";
import type { ValueSite } from "./sites.ts";
import { siteOutcome } from "./value-checks.ts";

/** @hime5 hime5.site-outcomes.project-sites */
export interface ProjectSites {
  readonly nodes: readonly ValueSite["node"][];
  readonly outcomes: readonly SiteOutcome[];
}

const leavesTrace = (outcome: SiteOutcome): boolean =>
  Option.isSome(outcome.comparison) ||
  Arr.isReadonlyArrayNonEmpty(outcome.fallback.problems) ||
  Arr.isReadonlyArrayNonEmpty(outcome.fallback.unowned);

export const projectSitesOf =
  (lookup: OwnerLookupContext) =>
  (project: IndexedProject): ProjectSites => {
    const { checker } = project;
    const sites = sitesIn(checker)(project);
    const flowContext = { checker, program: project.program, sites };
    const context = {
      ...lookup,
      vocabularies: project.library.vocabularies,
      flows: pipe(
        project.sourceFiles,
        Arr.flatMap((sourceFile) => flowsIn(flowContext)(sourceFile)),
      ),
    };
    return {
      nodes: pipe(
        sites,
        Arr.map((site) => site.node),
      ),
      outcomes: pipe(sites, Arr.map(siteOutcome(context)), Arr.filter(leavesTrace)),
    };
  };
