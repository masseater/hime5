import type { Problem } from "@r_masseater/repo-kit/problem";
import type { Project, SourceCheck } from "@r_masseater/repo-kit/project";
import { Option, Array as Arr, pipe } from "effect";

import { isTestFilePath } from "#/concept-report.ts";

import { fileChecksOf } from "./file-checks.ts";
import { flowsIn } from "./flows.ts";
import { fileFactsIn } from "./free-literals.ts";
import type { FileFacts } from "./free-literals.ts";
import { ownerDeclarationsIn } from "./owners.ts";
import type { Owner } from "./owners.ts";
import { sitesIn } from "./sites.ts";
import type { ValueSite } from "./sites.ts";
import { checkOwnedLiterals, siteVerdict } from "./value-checks.ts";

/** @hime5 hime5.analysis.project-analysis */
export interface ProjectAnalysis {
  readonly problems: readonly Problem[];
  readonly unowned: readonly ValueSite[];
  readonly literals: readonly FileFacts[];
}

export const isVisibleOwnerTo =
  (project: Project) =>
  (owner: Owner): boolean =>
    pipe(
      project.sourceFiles,
      Arr.some((sourceFile) => sourceFile.fileName === owner.file),
    ) ||
    Option.isSome(Option.fromUndefinedOr(project.program.getSourceFile(owner.file))) ||
    (owner.upstream !== true &&
      Option.isNone(owner.packageName) &&
      Option.isNone(project.packageName)) ||
    Option.exists(
      owner.packageName,
      (name) =>
        Option.contains(project.packageName, name) || project.workspaceDependencies.includes(name),
    );

const nodesOf = (sites: readonly ValueSite[]): readonly ValueSite["node"][] =>
  pipe(
    sites,
    Arr.map((site) => site.node),
  );

const productionFilesOf = (project: Project): Project["sourceFiles"] =>
  pipe(
    project.sourceFiles,
    Arr.filter((sourceFile) => !isTestFilePath(sourceFile.fileName)),
  );

const runChecks =
  (checks: ReturnType<typeof fileChecksOf>) =>
  (sourceFile: Project["sourceFiles"][number]): readonly Problem[] =>
    pipe(
      checks,
      Arr.flatMap((check) => check(sourceFile)),
    );

/** @hime5 hime5.analysis.project-checks */
export interface ProjectChecks {
  readonly owners: readonly Owner[];
  readonly sourceChecks: readonly SourceCheck[];
}

export const analyzeProject =
  ({ owners, sourceChecks }: ProjectChecks) =>
  (project: Project): ProjectAnalysis => {
    const { checker } = project;
    const ownerDeclarations = ownerDeclarationsIn(owners)(project);
    const sites = sitesIn(checker)(project);
    const flowContext = { checker, program: project.program, sites };
    const context = {
      checker,
      owners: pipe(owners, Arr.filter(isVisibleOwnerTo(project))),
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
          Arr.flatMap((sourceFile) => checkOwnedLiterals(context)(sourceFile)),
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
