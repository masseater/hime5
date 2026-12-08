import { Array as Arr, Order, Schema, pipe } from "effect";

import type { Node } from "./compiler.ts";
import { columnOf, lineOf } from "./syntax.ts";

const RuleNameSchema = Schema.String.check(Schema.isPattern(/^[a-z]+(?:-[a-z]+)*$/u));

export type RuleName = typeof RuleNameSchema.Type;

const ProblemSchema = Schema.Struct({
  file: Schema.String,
  line: Schema.Int,
  column: Schema.Int,
  rule: RuleNameSchema,
  message: Schema.String,
});

export type Problem = typeof ProblemSchema.Type;

export const ProblemList = Schema.Array(ProblemSchema);

/** @hime5 repo-kit.problem.candidate-limit Most alternatives a finding names when it suggests what was meant. */
export const CANDIDATE_LIMIT = 3;

/** @hime5 repo-kit.problem.first-position Line and column of a finding that concerns a whole file. */
const FIRST = 1;

export interface Position {
  readonly line: number;
  readonly column: number;
}

export const problemAtPosition =
  (rule: RuleName) =>
  (file: string, { line, column }: Readonly<Position>, message: string): Problem => ({
    file,
    line,
    column,
    rule,
    message,
  });

export const problemInFile =
  (rule: RuleName) =>
  (file: string, message: string): Problem =>
    problemAtPosition(rule)(file, { line: FIRST, column: FIRST }, message);

export interface Finding {
  readonly rule: RuleName;
  readonly message: string;
}

export const problemAt =
  ({ rule, message }: Finding) =>
  (node: Node): Problem => ({
    file: node.getSourceFile().fileName,
    line: lineOf(node),
    column: columnOf(node),
    rule,
    message,
  });

const problemOrder: Order.Order<Problem> = Order.combineAll([
  Order.mapInput(Order.String, (problem: Problem) => problem.file),
  Order.mapInput(Order.Number, (problem: Problem) => problem.line),
  Order.mapInput(Order.Number, (problem: Problem) => problem.column),
  Order.mapInput(Order.String, (problem: Problem) => problem.rule),
  Order.mapInput(Order.String, (problem: Problem) => problem.message),
]);

const problemKey = (problem: Problem): string =>
  pipe(
    [problem.file, String(problem.line), String(problem.column), problem.rule, problem.message],
    Arr.join("\0"),
  );

export const sortProblems = (problems: readonly Problem[]): readonly Problem[] =>
  Arr.sort(
    Arr.dedupeWith(problems, (left, right) => problemKey(left) === problemKey(right)),
    problemOrder,
  );

export const describeFinding = (problem: Problem): string => `[${problem.rule}] ${problem.message}`;

export const formatProblem =
  (relative: (file: string) => string) =>
  (problem: Problem): string =>
    `${relative(problem.file)}:${String(problem.line)}:${String(problem.column)} ${describeFinding(problem)}`;
