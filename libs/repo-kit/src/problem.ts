import { Array as Arr, Order, Schema, pipe } from "effect";

import type { Node } from "./compiler.ts";
import { columnOf, lineOf } from "./syntax.ts";

/** Shape of a rule name: lowercase words joined by hyphens. */
const RuleNameSchema = Schema.String.check(Schema.isPattern(/^[a-z]+(?:-[a-z]+)*$/u));

/** Name of the check that reports a problem, shown in brackets next to it. */
export type RuleName = typeof RuleNameSchema.Type;

/** Shape of one finding as the checks report it and as JSON output carries it. */
const ProblemSchema = Schema.Struct({
  file: Schema.String,
  line: Schema.Int,
  column: Schema.Int,
  rule: RuleNameSchema,
  message: Schema.String,
});

/** One finding of a check, placed at a file, line and column. */
export type Problem = typeof ProblemSchema.Type;

/** Shape of the list of findings that a JSON report holds. */
export const ProblemList = Schema.Array(ProblemSchema);

/**
 * Most alternatives a finding names when it suggests what was meant.
 * @hime5 repo-kit.problem.candidate-limit
 */
export const CANDIDATE_LIMIT = 3;

/**
 * Line and column of a finding that concerns a whole file.
 * @hime5 repo-kit.problem.first-position
 */
const FIRST = 1;

/** Line and column of a finding, counted from one. */
export interface Position {
  readonly line: number;
  readonly column: number;
}

/** Builds a finding of a rule at a known position. */
export const problemAtPosition =
  (rule: RuleName) =>
  (file: string, { line, column }: Readonly<Position>, message: string): Problem => ({
    file,
    line,
    column,
    rule,
    message,
  });

/** Builds a finding of a rule that concerns a whole file. */
export const problemInFile =
  (rule: RuleName) =>
  (file: string, message: string): Problem =>
    problemAtPosition(rule)(file, { line: FIRST, column: FIRST }, message);

/** What a rule reports, before it is placed in a file. */
export interface Finding {
  readonly rule: RuleName;
  readonly message: string;
}

/** Places a finding at the start of a syntax node. */
export const problemAt =
  ({ rule, message }: Finding) =>
  (node: Node): Problem => ({
    file: node.getSourceFile().fileName,
    line: lineOf(node),
    column: columnOf(node),
    rule,
    message,
  });

/** Orders findings by file, position, rule and message, so output is stable. */
const problemOrder: Order.Order<Problem> = Order.combineAll([
  Order.mapInput(Order.String, (problem: Problem) => problem.file),
  Order.mapInput(Order.Number, (problem: Problem) => problem.line),
  Order.mapInput(Order.Number, (problem: Problem) => problem.column),
  Order.mapInput(Order.String, (problem: Problem) => problem.rule),
  Order.mapInput(Order.String, (problem: Problem) => problem.message),
]);

/** Identifies a finding by everything it reports, to drop repeats. */
const problemKey = (problem: Problem): string =>
  pipe(
    [problem.file, String(problem.line), String(problem.column), problem.rule, problem.message],
    Arr.join("\0"),
  );

/** Drops repeated findings and puts the rest in a stable order. */
export const sortProblems = (problems: readonly Problem[]): readonly Problem[] =>
  Arr.sort(
    Arr.dedupeWith(problems, (left, right) => problemKey(left) === problemKey(right)),
    problemOrder,
  );

/** Writes the rule and message of a finding. */
export const describeFinding = (problem: Problem): string => `[${problem.rule}] ${problem.message}`;

/** Writes a finding as one line with its path, position, rule and message. */
export const formatProblem =
  (relative: (file: string) => string) =>
  (problem: Problem): string =>
    `${relative(problem.file)}:${String(problem.line)}:${String(problem.column)} ${describeFinding(problem)}`;
