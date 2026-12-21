import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { uniqueByKey } from "@r_masseater/repo-kit/syntax";
import { formatValues, valueKey } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";

import type { ProjectFacts } from "./facts.ts";
import type { LiteralSite } from "./literal-sites.ts";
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

type Place = Pick<LiteralSite, "file" | "line" | "column">;

const placeKey = (place: Place): string =>
  `${place.file}:${String(place.line)}:${String(place.column)}`;

/** @hime5 hime5.owned-literals.literal-context */
interface LiteralContext {
  readonly byValue: ReadonlyMap<string, readonly Owner[]>;
  readonly ownerKeys: ReadonlySet<string>;
  readonly constants: ReadonlyMap<string, LiteralConstant>;
  readonly skipped: ReadonlySet<string>;
}

const contextOf = (
  facts: readonly ProjectFacts[],
  owners: readonly Owner[],
  settled: readonly Problem[],
): LiteralContext => ({
  byValue: ownersByStringValue(owners),
  ownerKeys: new Set(
    pipe(
      owners,
      Arr.map((owner) => owner.key),
    ),
  ),
  constants: new Map(
    pipe(
      facts,
      Arr.flatMap((found) => found.ownerScan.constants),
      Arr.map((constant) => [constant.key, constant] as const),
    ),
  ),
  skipped: new Set(
    pipe(
      facts,
      Arr.flatMap((found) => found.problems),
      Arr.filter((problem) => problem.rule === OWNED_LITERAL_RULE),
      Arr.appendAll(settled),
      Arr.map(placeKey),
    ),
  ),
});

const isReportable =
  (context: LiteralContext) =>
  (site: LiteralSite): boolean =>
    !Option.exists(site.declarationKey, (key) => context.ownerKeys.has(key)) &&
    !context.skipped.has(placeKey(site)) &&
    !pipe(
      site.enclosingSets,
      Arr.some((place) => context.skipped.has(placeKey(place))),
    );

const messageOf = (
  context: LiteralContext,
  site: LiteralSite,
  holders: readonly Owner[],
): string => {
  const access = pipe(holders, Arr.map(accessOf(context.constants, site.value)), Arr.join(" or "));
  return `${formatValues([site.value])} is a value of ${describeHolders(holders)}. Read it as ${access} instead of writing the literal.`;
};

const isReachable =
  (found: ProjectFacts) =>
  (owner: Owner): boolean =>
    Option.exists(
      owner.packageName,
      (name) => Option.contains(found.packageName, name) || found.dependencyNames.includes(name),
    );

const problemOf =
  (context: LiteralContext, found: ProjectFacts) =>
  (site: LiteralSite): readonly Problem[] =>
    Option.fromUndefinedOr(context.byValue.get(site.value)).pipe(
      Option.map((holders) =>
        pipe(
          holders,
          Arr.filter((owner) => isReachable(found)(owner)),
        ),
      ),
      Option.filter((holders) => Arr.isReadonlyArrayNonEmpty(holders)),
      Option.map((holders) => messageOf(context, site, holders)),
      Option.map((message) => problemAtPosition(OWNED_LITERAL_RULE)(site.file, site, message)),
      Option.toArray,
    );

/** @hime5 hime5.owned-literals.literal-check */
export interface LiteralCheck {
  readonly facts: readonly ProjectFacts[];
  readonly owners: readonly Owner[];
  readonly settings: GlossarySettings;
  readonly settled: readonly Problem[];
}

export const ownedLiteralSiteProblems = ({
  facts,
  owners,
  settings,
  settled,
}: LiteralCheck): readonly Problem[] => {
  const context = contextOf(facts, owners, settled);
  return pipe(
    facts,
    Arr.filter((found) => !isGlossaryPackage(settings)(found.packageName)),
    Arr.flatMap((found) =>
      pipe(
        found.literalSites,
        Arr.filter(isReportable(context)),
        Arr.flatMap(problemOf(context, found)),
      ),
    ),
  );
};
