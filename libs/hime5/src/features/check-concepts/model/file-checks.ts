import type { Project, SourceCheck } from "@r_masseater/repo-kit/project";
import { Array as Arr, pipe } from "effect";

import { untaggedConstantsIn } from "./concept-tags.ts";
import { outsideNameProblemsIn } from "./outside-names.ts";
import { shapeProblemsIn } from "./shapes.ts";

/**
 * Per-file checks run on every source file: shapes, outside names, untagged constants and the extra
 * checks given.
 */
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
  untaggedConstantsIn(project.checker),
  ...pipe(
    sourceChecks,
    Arr.map((check) => check(project.checker)),
  ),
];
