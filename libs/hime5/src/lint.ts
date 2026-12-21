import type { Problem } from "@r_masseater/repo-kit/problem";
import type { Finding, ToolError } from "@r_masseater/vpa";
import { isNativeRule } from "@r_masseater/vpa-lintframe";
import type { ActiveRule, Lint, LintGroup, NativeRule } from "@r_masseater/vpa-lintframe";
import { checkNative, encodeInput } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Order, Path, pipe } from "effect";

import {
  combineOwnerScans,
  ownersWithGlossary,
  projectFactsInParallel,
  repositoryProblemsAt,
} from "#/check-concepts/index.ts";
import type { RepositoryOptions } from "#/check-concepts/index.ts";
import { conceptListOf } from "#/concept-list.ts";
import { withRepositoryFiles } from "#/repository-files.ts";
import type { Concepts, Own, Rule } from "#/types.ts";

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
  });

const conceptsOf = Effect.fn(function* conceptsOf(
  root: string,
  relative: (file: string) => string,
  options: RepositoryOptions,
) {
  const facts = yield* projectFactsInParallel(root);
  const found = yield* repositoryProblemsAt(root, facts, options);
  const scan = combineOwnerScans(
    pipe(
      facts,
      Arr.map((project) => project.ownerScan),
    ),
  );
  return {
    root,
    ...conceptListOf({ ...scan, owners: ownersWithGlossary(scan, options) }, relative),
    problems: pipe(
      found,
      Arr.map((problem) => ({ ...problem, file: relative(problem.file) })),
    ),
  } satisfies Concepts;
});

const runRules =
  (concepts: Concepts) =>
  (
    input: Uint8Array,
    rules: readonly ActiveRule<Rule | NativeRule>[],
  ): Effect.Effect<readonly Finding[], ToolError> =>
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
  groups: readonly LintGroup<Rule | NativeRule>[],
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
export const lint: Lint<Rule, Own> = ({ root, groups, settings }) =>
  Effect.gen(function* lintConcepts() {
    const path = yield* Path.Path;
    const concepts = yield* conceptsOf(root, (file) => path.relative(root, file), settings);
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
