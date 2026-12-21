import type { IndexedProject, Project, SourceCheck } from "@r_masseater/repo-kit/project";
import { Array as Arr, pipe } from "effect";

import { isTestFilePath } from "#/concept-report.ts";

import type { ProjectFacts } from "./facts.ts";
import { projectFileProblemsOf } from "./file-checks.ts";
import { ownerLookupOf } from "./lookup-context.ts";
import { ownedLiteralProblems } from "./owner-lookup.ts";
import { ownerDeclarationsIn } from "./owners.ts";
import type { OwnerScan } from "./owners.ts";
import { projectLiteralsOf } from "./project-literals.ts";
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
      ...projectLiteralsOf(project, {
        excluded,
        setNodes: sites.nodes,
        distinctRanges: ownerScan.distinctCandidates,
      }),
      packageName: project.packageName,
      dependencyNames: [
        ...pipe(
          project.dependencies,
          Arr.map((entry) => entry.packageName),
        ),
        ...project.workspaceDependencies,
      ],
    };
  };
