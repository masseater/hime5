import type { Problem } from "@r_masseater/repo-kit/problem";
import type { IndexedProject, Project, SourceCheck } from "@r_masseater/repo-kit/project";
import { Array as Arr, pipe } from "effect";

import { conceptTagProblemsIn } from "./concept-tags.ts";
import { outsideNameProblemsIn } from "./outside-names.ts";
import { shapeProblemsIn } from "./shapes.ts";

const fileChecksOf = (
  project: IndexedProject,
  sourceChecks: readonly SourceCheck[],
): readonly ReturnType<SourceCheck>[] => [
  shapeProblemsIn({
    checker: project.checker,
    program: project.program,
    shapes: project.library.shapes,
  }),
  outsideNameProblemsIn(project),
  conceptTagProblemsIn(project.checker, project.program),
  ...pipe(
    sourceChecks,
    Arr.map((check) => check(project.checker)),
  ),
];

const runChecks =
  (checks: readonly ReturnType<SourceCheck>[]) =>
  (sourceFile: Project["sourceFiles"][number]): readonly Problem[] =>
    pipe(
      checks,
      Arr.flatMap((check) => check(sourceFile)),
    );

export const projectFileProblemsOf = (
  project: IndexedProject,
  sourceChecks: readonly SourceCheck[],
): readonly Problem[] => {
  const checks = fileChecksOf(project, sourceChecks);
  return pipe(project.sourceFiles, Arr.flatMap(runChecks(checks)));
};
