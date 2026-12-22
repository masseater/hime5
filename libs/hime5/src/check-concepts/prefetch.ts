import { descendantsOf } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, pipe } from "effect";

import { isCallExpression, isNumericLiteral, isStringLiteral } from "#/compiler.ts";
import type { Expression, Node } from "#/compiler.ts";
import { prefetchOf, valueProbesAhead } from "#/repo-kit/index.ts";
import type { Project } from "#/repo-kit/index.ts";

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
