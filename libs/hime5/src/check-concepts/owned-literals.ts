import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { uniqueByKey } from "@r_masseater/repo-kit/syntax";
import { valueKey } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";

import type { ProjectFacts } from "./facts.ts";
import { describeHolders } from "./owner-lookup.ts";
import type { LiteralConstant, Owner, OwnerScan } from "./owners.ts";

/** @hime5 hime5.owned-literals.rule */
const OWNED_LITERAL_RULE = "owned-literal";

/** @hime5 hime5.owned-literals.glossary-settings */
export interface GlossarySettings {
  readonly glossary?: string | undefined;
}

const isGlossaryPackage =
  ({ glossary }: GlossarySettings) =>
  (packageName: Option.Option<string>): boolean =>
    Option.exists(packageName, (name) => name === glossary);

export const ownersWithGlossary = (scan: OwnerScan, settings: GlossarySettings): readonly Owner[] =>
  uniqueByKey((owner: Owner) => owner.key)([
    ...scan.owners,
    ...pipe(
      scan.constants,
      Arr.filter(
        (constant) => constant.exported && isGlossaryPackage(settings)(constant.packageName),
      ),
    ),
  ]);

const accessOf =
  (constants: ReadonlyMap<string, LiteralConstant>, value: Value) =>
  (owner: Owner): string =>
    Option.fromUndefinedOr(constants.get(owner.key)).pipe(
      Option.flatMap((constant) =>
        Arr.findFirst(constant.entries, (entry) => valueKey(entry.value) === valueKey(value)),
      ),
      Option.match({
        onNone: () => owner.name,
        onSome: (entry) => `${owner.name}${entry.path}`,
      }),
    );

const ownersByStringValue = (owners: readonly Owner[]): ReadonlyMap<string, readonly Owner[]> => {
  const byValue = new Map<string, Owner[]>();
  for (const owner of owners) {
    for (const value of owner.values) {
      if (typeof value === "string") {
        byValue.getOrInsert(value, []).push(owner);
      }
    }
  }
  return byValue;
};

const isSettled =
  (places: ReadonlySet<string>) =>
  (place: { readonly file: string; readonly line: number; readonly column: number }): boolean =>
    places.has(placeKey(place));

const placeKey = (place: {
  readonly file: string;
  readonly line: number;
  readonly column: number;
}): string => `${place.file}:${String(place.line)}:${String(place.column)}`;

export const ownedLiteralSiteProblems = (
  facts: readonly ProjectFacts[],
  owners: readonly Owner[],
  settings: GlossarySettings,
  settled: readonly Problem[],
): readonly Problem[] => {
  const settledPlaces: ReadonlySet<string> = new Set(pipe(settled, Arr.map(placeKey)));
  const byValue = ownersByStringValue(owners);
  const ownerKeys: ReadonlySet<string> = new Set(
    pipe(
      owners,
      Arr.map((owner) => owner.key),
    ),
  );
  const constants = new Map(
    pipe(
      facts,
      Arr.flatMap((found) => found.ownerScan.constants),
      Arr.map((constant) => [constant.key, constant] as const),
    ),
  );
  const reported: ReadonlySet<string> = new Set(
    pipe(
      facts,
      Arr.flatMap((found) => found.problems),
      Arr.filter((problem) => problem.rule === OWNED_LITERAL_RULE),
      Arr.map(placeKey),
    ),
  );
  return pipe(
    facts,
    Arr.filter((found) => !isGlossaryPackage(settings)(found.packageName)),
    Arr.flatMap((found) => found.literalSites),
    Arr.filter(
      (site) =>
        !Option.exists(site.declarationKey, (key) => ownerKeys.has(key)) &&
        !reported.has(placeKey(site)) &&
        !pipe(site.enclosingSets, Arr.some(isSettled(settledPlaces))),
    ),
    Arr.flatMap((site) =>
      Option.fromUndefinedOr(byValue.get(site.value)).pipe(
        Option.map((holders) =>
          problemAtPosition(OWNED_LITERAL_RULE)(
            site.file,
            site,
            `${JSON.stringify(site.value)} is a value of ${describeHolders(holders)}. Read it as ${pipe(
              holders,
              Arr.map(accessOf(constants, site.value)),
              Arr.join(" or "),
            )} instead of writing the literal.`,
          ),
        ),
        Option.toArray,
      ),
    ),
  );
};
