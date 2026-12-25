import type { defineLinter } from "@r_masseater/vpa-lintframe";
import type { Effect } from "effect";

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

type RuleOptions = Effect.Success<
  ReturnType<ReturnType<typeof defineLinter>["resolve"]>
>[number]["options"];

/** @hime5 hime5.types.value */
export type ConceptValue = string | number;

/** @hime5 hime5.types.concept */
export interface ConceptEntry {
  readonly id: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly package?: string;
  readonly upstream: boolean;
}

/** @hime5 hime5.types.owner */
export interface OwnerEntry extends ConceptEntry {
  readonly values: readonly ConceptValue[];
  readonly distinctReason?: string;
}

/** @hime5 hime5.types.concept-list */
export interface ConceptList {
  readonly concepts: readonly ConceptEntry[];
  readonly owners: readonly OwnerEntry[];
}

/** @hime5 hime5.types.problem */
export interface Problem {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
  readonly message: string;
  readonly fix?: { readonly range: readonly [start: number, end: number]; readonly text: string };
}

/** @hime5 hime5.types.concepts */
export interface Concepts extends ConceptList {
  readonly root: string;
  readonly problems: readonly Problem[];
}

/** @hime5 hime5.types.rule */
export interface Rule extends RuleMeta {
  readonly check: (concepts: Concepts, options: RuleOptions) => readonly Problem[];
}
