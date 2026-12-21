import type { Problem } from "@r_masseater/repo-kit/problem";
import type {
  LintSettings,
  Plugin as FramePlugin,
  RuleMeta,
  RuleOptions,
} from "@r_masseater/vpa-lintframe";

export type { RuleEntry, RuleOptions } from "@r_masseater/vpa-lintframe";

export type { Problem as ConceptProblem } from "@r_masseater/repo-kit/problem";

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

/** @hime5 hime5.types.concepts */
export interface Concepts extends ConceptList {
  readonly root: string;
  readonly problems: readonly Problem[];
}

/** @hime5 hime5.types.rule */
export interface Rule extends RuleMeta {
  readonly check: (concepts: Concepts, options: RuleOptions) => readonly Problem[];
}

/** @hime5 hime5.types.plugin */
export type Plugin = FramePlugin<Rule>;

/** @hime5 hime5.types.own */
export interface Own {
  readonly glossary?: string;
}

/** @hime5 hime5.types.settings */
export type Hime5Settings = LintSettings<Rule, Own>;
