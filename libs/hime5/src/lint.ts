import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { isNativeRule } from "@r_masseater/vpa-lintframe";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { checkNative, encodeInput } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Order, Path, pipe } from "effect";

import {
  combineOwnerScans,
  projectFactsInParallel,
  repositoryProblemsAt,
  withTagFixes,
} from "#/check-concepts/index.ts";
import { conceptListOf } from "#/concept-list.ts";
import type { OwnSchema } from "#/own-settings.ts";
import type { Problem } from "#/repo-kit/index.ts";
import { withRepositoryFiles } from "#/repository-files.ts";
import type { Concepts, Rule } from "#/types.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type LintCall = Parameters<
  Parameters<typeof defineLinter<Rule, typeof OwnSchema.fields>>[0]["lint"]
>[0];

type LintGroup = LintCall["groups"][number];

type Active = LintGroup["rules"][number];

/** @hime5 hime5.lint.no-position */
const NO_POSITION = 0;

const positionOf = (value: number | undefined): number => value ?? NO_POSITION;

const byPlace: Order.Order<Finding> = Order.combineAll([
  Order.mapInput(Order.String, (finding: Finding) => finding.file),
  Order.mapInput(Order.Number, (finding: Finding) => positionOf(finding.line)),
  Order.mapInput(Order.Number, (finding: Finding) => positionOf(finding.column)),
  Order.mapInput(Order.String, (finding: Finding) => finding.rule),
  Order.mapInput(Order.String, (finding: Finding) => finding.message),
]);

const findingOf =
  (id: string) =>
  (problem: Problem): Finding => ({
    rule: id,
    file: problem.file,
    line: problem.line,
    column: problem.column,
    message: problem.message,
    fix: problem.fix,
  });

const conceptsOf = Effect.fn(function* conceptsOf(
  root: string,
  relative: (file: string) => string,
) {
  const facts = yield* projectFactsInParallel(root);
  const found = yield* repositoryProblemsAt(root, facts);
  const scan = combineOwnerScans(
    pipe(
      facts,
      Arr.map((project) => project.ownerScan),
    ),
  );
  const fixable = yield* withTagFixes(root, scan.concepts, found);
  return {
    root,
    ...conceptListOf(scan, relative),
    problems: pipe(
      fixable,
      Arr.map((problem) => ({ ...problem, file: relative(problem.file) })),
    ),
  } satisfies Concepts;
});

const runRules =
  (concepts: Concepts) =>
  (input: Uint8Array, rules: readonly Active[]): Effect.Effect<readonly Finding[], ToolError> =>
    Effect.forEach(
      rules,
      ({ id, rule, options }) => {
        if (isNativeRule(rule)) {
          return checkNative(input)({ id, rule, options });
        }
        const reported = pipe(rule.check(concepts, options), Arr.map(findingOf(id)));
        return Effect.succeed(reported);
      },
      { concurrency: 1 },
    ).pipe(Effect.map(Arr.flatten));

const inGroups = (
  groups: readonly LintGroup[],
  findings: readonly Finding[],
): readonly Finding[] => {
  const files = new Set(
    pipe(
      groups,
      Arr.flatMap(({ files: grouped }) => grouped),
    ),
  );
  return pipe(
    findings,
    Arr.filter((finding) => files.has(finding.file)),
    Arr.sortBy(byPlace),
  );
};

/** @internal */
export const lint = ({
  root,
  groups,
}: LintCall): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Effect.gen(function* lintConcepts() {
    const path = yield* Path.Path;
    const concepts = yield* conceptsOf(root, (file) => path.relative(root, file));
    const input = yield* encodeInput({
      root,
      files: [],
      read: { concepts: concepts.concepts, owners: concepts.owners },
    });
    const rules = pipe(
      groups,
      Arr.flatMap((group) => group.rules),
    );
    const found = yield* runRules(concepts)(input, rules);
    return inGroups(groups, found);
  }).pipe(withRepositoryFiles);
