import type { Project, SourceCheck } from "@r_masseater/repo-kit/project";
import { Array as Arr, pipe } from "effect";

import { untaggedConstantsIn, untaggedTypesIn } from "./concept-tags.ts";
import { outsideNameProblemsIn } from "./outside-names.ts";
import { shapeProblemsIn } from "./shapes.ts";

export const fileChecksOf = (
  project: Project,
  sourceChecks: readonly SourceCheck[],
): readonly ReturnType<SourceCheck>[] => [
  shapeProblemsIn({
    checker: project.checker,
    program: project.program,
    shapes: project.library.shapes,
  }),
  outsideNameProblemsIn(project),
  untaggedConstantsIn(project.checker, project.program),
  untaggedTypesIn(project.checker, project.program),
  ...pipe(
    sourceChecks,
    Arr.map((check) => check(project.checker)),
  ),
];
