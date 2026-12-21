import {
  isCallExpression,
  isNumericLiteral,
  isStringLiteral,
} from "@r_masseater/repo-kit/compiler";
import type { Expression, Node } from "@r_masseater/repo-kit/compiler";
import { prefetchOf, valueProbesAhead } from "@r_masseater/repo-kit/project";
import type { Project } from "@r_masseater/repo-kit/project";
import { descendantsOf } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, pipe } from "effect";

import { isFlowSource } from "./flows.ts";
import { isExpressionSite } from "./sites.ts";

const isQueried = (node: Node): node is Expression =>
  isFlowSource(node) || isExpressionSite(node) || isStringLiteral(node) || isNumericLiteral(node);

/** @internal */
export const prefetchProject = (project: Project): void => {
  const prefetch = prefetchOf(project.checker);
  for (const sourceFile of project.sourceFiles) {
    const queried = pipe(descendantsOf(sourceFile), Arr.filter(isQueried));
    prefetch.contextualTypes(queried);
    valueProbesAhead(project.checker)(prefetch.typesAt(queried));
    prefetch.resolvedSignatures(pipe(queried, Arr.filter(isCallExpression)));
  }
};
