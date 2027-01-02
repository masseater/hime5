import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { Schema } from "effect";
import type { Effect } from "effect";

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

type RuleOptions = Effect.Success<
  ReturnType<ReturnType<typeof defineLinter>["resolve"]>
>[number]["options"];

/** @hime5 hime5.types.concept-value */
const StatedValue = Schema.Union([Schema.String, Schema.Finite]);

/** @hime5 hime5.types.concept */
const ConceptEntry = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  file: Schema.String,
  line: Schema.Finite,
  column: Schema.Finite,
  package: Schema.optionalKey(Schema.String),
  upstream: Schema.Boolean,
});

/** @hime5 hime5.types.owner */
const OwnerEntry = Schema.Struct({
  ...ConceptEntry.fields,
  values: Schema.Array(StatedValue),
});

/** @hime5 hime5.types.finding */
const Finding = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  column: Schema.Finite,
  message: Schema.String,
  fix: Schema.optionalKey(
    Schema.Struct({ start: Schema.Finite, end: Schema.Finite, text: Schema.String }),
  ),
});

/** @hime5 hime5.types.problem-rule */
const ProblemRule = Schema.Literals([
  "concept-name",
  "concept-tag",
  "duplicate-text",
  "duplicate-value-set",
  "hand-written-names",
  "library-shape",
  "library-value-set",
  "owned-literal",
  "owner-annotation",
  "owner-extension",
  "owner-value-set",
  "renamed-type",
  "shared-literal",
]);

/** @hime5 hime5.types.problem */
const ReportedProblem = Schema.Struct({ ...Finding.fields, rule: ProblemRule });

export type Problem = typeof ReportedProblem.Type;

/** @hime5 hime5.types.answer */
export const Answer = Schema.Struct({
  concepts: Schema.Array(ConceptEntry),
  owners: Schema.Array(OwnerEntry),
  problems: Schema.Array(ReportedProblem),
  unread: Schema.Array(Schema.String),
  faults: Schema.Array(Schema.String),
});

/** @hime5 hime5.types.concepts */
export interface Concepts extends Omit<typeof Answer.Type, "unread" | "faults"> {
  readonly root: string;
}

/** @hime5 hime5.types.rule */
export interface Rule extends RuleMeta {
  readonly reports?: Problem["rule"];
  readonly check: (concepts: Concepts, options: RuleOptions) => readonly (typeof Finding.Type)[];
}
