import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { isNativeRule } from "@r_masseater/vpa-lintframe";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { checkNative } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Order, Struct, pipe } from "effect";

import { askedAmong } from "#/asked.ts";
import type { OwnSchema } from "#/own-settings.ts";
import { readRepository, refuseUnread } from "#/reading.ts";
import type { Concepts, Rule } from "#/types.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type LintCall = Parameters<
  Parameters<typeof defineLinter<Rule, typeof OwnSchema.fields>>[0]["lint"]
>[0];

type Active = LintCall["groups"][number]["rules"][number];

type ActiveRule<Given> = Omit<Active, "rule"> & Readonly<{ rule: Given }>;

type NativeRule = Parameters<ReturnType<typeof checkNative>>[0][number]["rule"];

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

const isNative = (active: Active): active is ActiveRule<NativeRule> => isNativeRule(active.rule);

const isScript = (active: Active): active is ActiveRule<Rule> => !isNativeRule(active.rule);

const scriptFindings =
  (concepts: Concepts) =>
  ({ id, rule, options }: ActiveRule<Rule>): readonly Finding[] =>
    pipe(
      rule.check(concepts, options),
      Arr.map((problem) => ({ ...problem, rule: id })),
    );

const inTargets = (
  targets: readonly string[],
  findings: readonly Finding[],
): readonly Finding[] => {
  const files = new Set(targets);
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
    const targets = pipe(groups, Arr.flatMap(Struct.get("files")));
    const rules = pipe(groups, Arr.flatMap(Struct.get("rules")));
    const concepts = yield* readRepository(root);
    const asked = yield* askedAmong(root, targets);
    yield* refuseUnread(concepts.files, asked);
    const scripts = pipe(rules, Arr.filter(isScript), Arr.flatMap(scriptFindings(concepts)));
    const read = Struct.pick(concepts, ["concepts", "owners"]);
    const checkRules = checkNative({ root, files: [], read });
    const natives = yield* checkRules(pipe(rules, Arr.filter(isNative)));
    return inTargets(targets, [...scripts, ...natives]);
  });
