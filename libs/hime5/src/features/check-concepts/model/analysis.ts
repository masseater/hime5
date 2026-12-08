import type { Problem } from "@r_masseater/repo-kit/problem";
import type { Project, SourceCheck } from "@r_masseater/repo-kit/project";
import { Option, Array as Arr, pipe } from "effect";

import { fileChecksOf } from "./file-checks.ts";
import { flowsIn } from "./flows.ts";
import { fileFactsIn } from "./free-literals.ts";
import type { FileFacts } from "./free-literals.ts";
import { TEST_FILE } from "./name-lists.ts";
import { ownerDeclarationsIn } from "./owners.ts";
import type { Owner } from "./owners.ts";
import { sitesOutside } from "./sites.ts";
import type { ValueSite } from "./sites.ts";
import { ownedLiteralProblems, siteVerdict } from "./value-checks.ts";

/**
 * What checking one project found: problems, literal sites no owner covers, and the literals of
 * each file.
 */
export interface ProjectAnalysis {
  readonly problems: readonly Problem[];
  readonly unowned: readonly ValueSite[];
  readonly literals: readonly FileFacts[];
}

/**
 * Tells whether a project can import an owner, from its own files, its package or a workspace
 * dependency.
 */
const isVisibleTo =
  (project: Project) =>
  (owner: Owner): boolean =>
    pipe(
      project.sourceFiles,
      Arr.some((sourceFile) => sourceFile.fileName === owner.file),
    ) ||
    Option.exists(
      owner.packageName,
      (name) =>
        Option.contains(project.packageName, name) || project.workspaceDependencies.includes(name),
    );

/** Syntax nodes of value sites, excluded from the literal checks that run per file. */
const nodesOf = (sites: readonly ValueSite[]): readonly ValueSite["node"][] =>
  pipe(
    sites,
    Arr.map((site) => site.node),
  );

/** Source files of a project other than tests, which may spell the values they pin as literals. */
const productionFilesOf = (project: Project): Project["sourceFiles"] =>
  pipe(
    project.sourceFiles,
    Arr.filter((sourceFile) => !TEST_FILE.test(sourceFile.fileName)),
  );

/** Runs every per-file check on one source file. */
const runChecks =
  (checks: ReturnType<typeof fileChecksOf>) =>
  (sourceFile: Project["sourceFiles"][number]): readonly Problem[] =>
    pipe(
      checks,
      Arr.flatMap((check) => check(sourceFile)),
    );

/**
 * Input that checks a project: the owners known across the repository and extra per-file checks.
 */
export interface ProjectChecks {
  readonly owners: readonly Owner[];
  readonly sourceChecks: readonly SourceCheck[];
}

/**
 * Checks one project for literals that should come from an owner and for every per-file concept
 * problem.
 */
export const analyzeProject =
  ({ owners, sourceChecks }: ProjectChecks) =>
  (project: Project): ProjectAnalysis => {
    const { checker } = project;
    const ownerDeclarations = ownerDeclarationsIn(owners)(project);
    const sites = sitesOutside(checker)(project, ownerDeclarations);
    const flowContext = { checker, program: project.program, sites };
    const context = {
      checker,
      owners: pipe(
        owners,
        Arr.filter((owner) => isVisibleTo(project)(owner)),
      ),
      vocabularies: project.library.vocabularies,
      flows: pipe(
        project.sourceFiles,
        Arr.flatMap((sourceFile) => flowsIn(flowContext)(sourceFile)),
      ),
    };
    const verdicts = pipe(
      sites,
      Arr.map((site) => siteVerdict(context)(site)),
    );
    const excluded = [...ownerDeclarations, ...nodesOf(sites)];
    const fileChecks = fileChecksOf(project, sourceChecks);
    return {
      problems: [
        ...pipe(
          verdicts,
          Arr.flatMap((found) => found.problems),
        ),
        ...pipe(
          productionFilesOf(project),
          Arr.flatMap((sourceFile) => ownedLiteralProblems(context)(sourceFile, excluded)),
        ),
        ...pipe(project.sourceFiles, Arr.flatMap(runChecks(fileChecks))),
      ],
      unowned: pipe(
        verdicts,
        Arr.flatMap((found) => found.unowned),
      ),
      literals: fileFactsIn(checker)(project.sourceFiles, excluded),
    };
  };
