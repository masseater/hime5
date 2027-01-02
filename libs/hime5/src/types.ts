import type { defineLinter } from "@r_masseater/vpa-lintframe";
import type { Effect } from "effect";

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

type RuleOptions = Effect.Success<
  ReturnType<ReturnType<typeof defineLinter>["resolve"]>
>[number]["options"];

/** @hime5 hime5.types.concept-value */
export type ConceptValue = string | number;

/** @hime5 hime5.types.concept */
interface ConceptEntry {
  readonly id: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly package?: string;
  readonly upstream: boolean;
}

/** @hime5 hime5.types.owner */
interface OwnerEntry extends ConceptEntry {
  readonly values: readonly ConceptValue[];
}

/** @hime5 hime5.types.finding */
interface Finding {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly fix?: { readonly start: number; readonly end: number; readonly text: string };
}

/** @hime5 hime5.types.problem */
export interface Problem extends Finding {
  readonly rule:
    | "concept-name"
    | "concept-tag"
    | "duplicate-text"
    | "duplicate-value-set"
    | "hand-written-names"
    | "library-shape"
    | "library-value-set"
    | "owned-literal"
    | "owner-annotation"
    | "owner-extension"
    | "owner-value-set"
    | "renamed-type"
    | "shared-literal";
}

/** @hime5 hime5.types.concepts */
export interface Concepts {
  readonly root: string;
  readonly concepts: readonly ConceptEntry[];
  readonly owners: readonly OwnerEntry[];
  readonly problems: readonly Problem[];
}

/** @hime5 hime5.types.rule */
export interface Rule extends RuleMeta {
  readonly reports?: Problem["rule"];
  readonly check: (concepts: Concepts, options: RuleOptions) => readonly Finding[];
}
