import type { mergeOutcomes } from "@r_masseater/vpa";
import { isNativeRule } from "@r_masseater/vpa-lintframe";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { checkNative } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Struct, pipe } from "effect";

import { readRepository } from "#/analysis/index.ts";
import type { Concepts, Rule } from "#/types.ts";

import type { OwnSchema } from "./own-settings.ts";
import { refuseUnread } from "./refuse-unread.ts";

type Lint = Parameters<typeof defineLinter<Rule, typeof OwnSchema.fields>>[0]["lint"];

type LintCall = Parameters<Lint>[0];

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type Active = LintCall["groups"][number]["rules"][number];

type ActiveRule<Given> = Omit<Active, "rule"> & Readonly<{ rule: Given }>;

type NativeRule = Parameters<ReturnType<typeof checkNative>>[0][number]["rule"];

const isNative = (active: Active): active is ActiveRule<NativeRule> => isNativeRule(active.rule);

const isScript = (active: Active): active is ActiveRule<Rule> => !isNativeRule(active.rule);

const scriptFindings =
  (concepts: Concepts) =>
  ({ id, rule, options }: ActiveRule<Rule>): readonly Finding[] =>
    pipe(
      rule.check(concepts, options),
      Arr.map((problem) => ({ ...problem, rule: id })),
    );

const inFiles =
  (files: readonly string[]) =>
  (findings: readonly Finding[]): readonly Finding[] => {
    const all = new Set(files);
    return pipe(
      findings,
      Arr.filter(({ file }) => all.has(file)),
    );
  };

/** @internal */
export const lint = ({ root, groups, asked, settings }: LintCall): ReturnType<Lint> =>
  Effect.gen(function* lintConcepts() {
    const rules = pipe(groups, Arr.flatMap(Struct.get("rules")));
    const concepts = yield* readRepository(root, settings.sharedConstants);
    yield* refuseUnread(concepts.unread, asked);
    const scripts = pipe(rules, Arr.filter(isScript), Arr.flatMap(scriptFindings(concepts)));
    const read = Struct.pick(concepts, ["concepts", "owners"]);
    const checkRules = checkNative({ root, files: [], read });
    const natives = yield* checkRules(pipe(rules, Arr.filter(isNative)));
    return { findings: inFiles(asked)([...scripts, ...natives.findings]) };
  });
