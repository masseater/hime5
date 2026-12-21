import type { IndexedProject, Project, SourceCheck } from "@r_masseater/repo-kit/project";
import { Array as Arr, pipe } from "effect";

import { isTestFilePath } from "#/concept-report.ts";

import type { ProjectFacts } from "./facts.ts";
import { projectFileProblemsOf } from "./file-checks.ts";
import { fileFactsIn } from "./free-literals.ts";
import { literalSitesOf } from "./literal-sites.ts";
import { ownerLookupOf } from "./lookup-context.ts";
import { ownedLiteralProblems } from "./owner-lookup.ts";
import { ownerDeclarationsIn } from "./owners.ts";
import type { OwnerScan } from "./owners.ts";
import { projectSitesOf } from "./site-outcomes.ts";

/** @hime5 hime5.analysis.project-checks */
export interface ProjectChecks {
  readonly ownerScan: OwnerScan;
  readonly sourceChecks: readonly SourceCheck[];
}

const productionFilesOf = (project: Project): Project["sourceFiles"] =>
  pipe(
    project.sourceFiles,
    Arr.filter((sourceFile) => !isTestFilePath(sourceFile.fileName)),
  );

export const projectFactsOf =
  ({ ownerScan, sourceChecks }: ProjectChecks) =>
  (project: IndexedProject): ProjectFacts => {
    const lookup = ownerLookupOf(project, ownerScan.owners);
    const sites = projectSitesOf(lookup)(project);
    const excluded = [...ownerDeclarationsIn(ownerScan.owners)(project), ...sites.nodes];
    return {
      ownerScan,
      problems: [
        ...pipe(
          productionFilesOf(project),
          Arr.flatMap((sourceFile) => ownedLiteralProblems(lookup)(sourceFile, [])),
        ),
        ...projectFileProblemsOf(project, sourceChecks),
      ],
      sites: sites.outcomes,
      literals: fileFactsIn(project.checker)(project.sourceFiles, excluded),
      packageName: project.packageName,
      literalSites: literalSitesOf(ownerScan.distinctCandidates, sites.nodes)(project),
    };
  };
