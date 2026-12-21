import { ProblemList } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, SchemaGetter, String as Str, pipe } from "effect";

import { ConceptKindSchema } from "#/concept-report.ts";

import type { FileFacts } from "./free-literals.ts";
import type { LiteralSite } from "./literal-sites.ts";
import type { Settled, SiteOutcome } from "./overlaps.ts";
import type { Owner, OwnerScan } from "./owners.ts";

/** @hime5 hime5.facts.project-facts */
export interface ProjectFacts {
  readonly ownerScan: OwnerScan;
  readonly problems: readonly Problem[];
  readonly sites: readonly SiteOutcome[];
  readonly literals: readonly FileFacts[];
  readonly packageName: Option.Option<string>;
  readonly dependencyNames: readonly string[];
  readonly literalSites: readonly LiteralSite[];
}

/** @hime5 hime5.facts.no-facts */
export const NO_FACTS: ProjectFacts = {
  ownerScan: {
    concepts: [],
    owners: [],
    constants: [],
    distinctCandidates: [],
    valueHolders: [],
    problems: [],
  },
  problems: [],
  sites: [],
  literals: [],
  packageName: Option.none(),
  dependencyNames: [],
  literalSites: [],
};

/** @hime5 hime5.facts.key-separator */
const KEY_SEPARATOR = "#";

/** @hime5 hime5.facts.value-schema */
const ValueSchema = Schema.Union([Schema.String, Schema.Finite]);

/** @hime5 hime5.facts.values-schema */
const Values = Schema.Array(ValueSchema);

/** @hime5 hime5.facts.strings-schema */
const Strings = Schema.Array(Schema.String);

/** @hime5 hime5.facts.maybe-string-schema */
const MaybeString = Schema.OptionFromNullOr(Schema.String);

/** @hime5 hime5.facts.placed-fields */
const placedFields = {
  key: Schema.String,
  conceptId: Schema.String,
  name: Schema.String,
  file: Schema.String,
  line: Schema.Int,
  column: Schema.Int,
  packageName: MaybeString,
};

/** @hime5 hime5.facts.concept-schema */
const ConceptSchema = Schema.Struct({
  ...placedFields,
  upstream: Schema.optionalKey(Schema.Boolean),
});

/** @hime5 hime5.facts.owner-schema */
const OwnerSchema = Schema.Struct({
  ...placedFields,
  upstream: Schema.optionalKey(Schema.Boolean),
  values: Values,
  distinctReason: Schema.optionalKey(Schema.String),
  derivedFrom: Schema.optionalKey(Strings),
});

/** @hime5 hime5.facts.literal-constant-schema */
const LiteralConstantSchema = Schema.Struct({
  ...placedFields,
  upstream: Schema.optionalKey(Schema.Boolean),
  values: Values,
  exported: Schema.Boolean,
  entries: Schema.Array(Schema.Struct({ value: ValueSchema, path: Schema.String })),
});

/** @hime5 hime5.facts.literal-site-schema */
const LiteralSiteSchema = Schema.Struct({
  file: Schema.String,
  line: Schema.Int,
  column: Schema.Int,
  value: Schema.String,
  declarationKey: MaybeString,
  enclosingSets: Schema.Array(
    Schema.Struct({
      file: Schema.String,
      line: Schema.Int,
      column: Schema.Int,
      pos: Schema.Int,
    }),
  ),
});

/** @hime5 hime5.facts.value-holder-schema */
const ValueHolderSchema = Schema.Struct({ ...placedFields, values: Values });

/** @hime5 hime5.facts.distinct-candidate-schema */
const DistinctCandidateSchema = Schema.Struct({
  ...placedFields,
  values: Values,
  kind: ConceptKindSchema,
  start: Schema.Int,
  end: Schema.Int,
  reason: Schema.String,
});

/** @hime5 hime5.facts.settled-schema */
const SettledSchema = Schema.Struct({
  problems: ProblemList,
  unowned: Schema.Array(
    Schema.Struct({
      file: Schema.String,
      start: Schema.Int,
      line: Schema.Int,
      column: Schema.Int,
      conceptId: MaybeString,
      values: Values,
    }),
  ),
});

/** @hime5 hime5.facts.comparison-schema */
const ComparisonSchema = Schema.Struct({
  site: Schema.Struct({
    file: Schema.String,
    line: Schema.Int,
    column: Schema.Int,
    declarationKey: MaybeString,
    conceptId: MaybeString,
  }),
  values: Values,
  excludedKeys: Strings,
});

/** @hime5 hime5.facts.site-outcome-schema */
const SiteOutcomeSchema = Schema.Struct({
  comparison: Schema.OptionFromNullOr(ComparisonSchema),
  fallback: SettledSchema,
});

/** @hime5 hime5.facts.project-facts-schema */
const ProjectFactsSchema = Schema.Struct({
  ownerScan: Schema.Struct({
    concepts: Schema.Array(ConceptSchema),
    owners: Schema.Array(OwnerSchema),
    constants: Schema.Array(LiteralConstantSchema),
    distinctCandidates: Schema.Array(DistinctCandidateSchema),
    valueHolders: Schema.Array(ValueHolderSchema),
    problems: ProblemList,
  }),
  problems: ProblemList,
  sites: Schema.Array(SiteOutcomeSchema),
  literals: Schema.Array(Schema.Struct({ file: Schema.String, values: Strings, imports: Strings })),
  packageName: MaybeString,
  dependencyNames: Strings,
  literalSites: Schema.Array(LiteralSiteSchema),
});

/** @hime5 hime5.facts.move */
type Move = (file: string) => string;

const movedKey =
  (move: Move) =>
  (key: string): string =>
    pipe(
      key,
      Str.lastIndexOf(KEY_SEPARATOR),
      Option.match({
        onNone: () => key,
        onSome: (at) => `${move(Str.takeLeft(at)(key))}${Str.slice(at)(key)}`,
      }),
    );

const movedPlaced =
  (move: Move) =>
  <Placed extends { readonly key: string; readonly file: string }>(placed: Placed): Placed => ({
    ...placed,
    key: movedKey(move)(placed.key),
    file: move(placed.file),
  });

const movedOwner =
  (move: Move) =>
  (owner: Owner): Owner => {
    const placed = movedPlaced(move)(owner);
    return pipe(
      Option.fromUndefinedOr(owner.derivedFrom),
      Option.match({
        onNone: () => placed,
        onSome: (derivedFrom) => ({
          ...placed,
          derivedFrom: pipe(derivedFrom, Arr.map(movedKey(move))),
        }),
      }),
    );
  };

const movedFile =
  (move: Move) =>
  <Filed extends { readonly file: string }>(filed: Filed): Filed => ({
    ...filed,
    file: move(filed.file),
  });

const movedSettled =
  (move: Move) =>
  (settled: Settled): Settled => ({
    problems: pipe(settled.problems, Arr.map(movedFile(move))),
    unowned: pipe(settled.unowned, Arr.map(movedFile(move))),
  });

const movedSite =
  (move: Move) =>
  (outcome: SiteOutcome): SiteOutcome => ({
    comparison: pipe(
      outcome.comparison,
      Option.map((comparison) => ({
        site: {
          ...movedFile(move)(comparison.site),
          declarationKey: pipe(comparison.site.declarationKey, Option.map(movedKey(move))),
        },
        values: comparison.values,
        excludedKeys: pipe(comparison.excludedKeys, Arr.map(movedKey(move))),
      })),
    ),
    fallback: movedSettled(move)(outcome.fallback),
  });

const movedLiteralSite =
  (move: Move) =>
  (site: LiteralSite): LiteralSite => ({
    file: move(site.file),
    line: site.line,
    column: site.column,
    value: site.value,
    declarationKey: pipe(site.declarationKey, Option.map(movedKey(move))),
    enclosingSets: pipe(site.enclosingSets, Arr.map(movedFile(move))),
  });

const movedFacts =
  (move: Move) =>
  (facts: ProjectFacts): ProjectFacts => ({
    ownerScan: {
      concepts: pipe(facts.ownerScan.concepts, Arr.map(movedPlaced(move))),
      owners: pipe(facts.ownerScan.owners, Arr.map(movedOwner(move))),
      constants: pipe(facts.ownerScan.constants, Arr.map(movedPlaced(move))),
      distinctCandidates: pipe(facts.ownerScan.distinctCandidates, Arr.map(movedPlaced(move))),
      valueHolders: pipe(facts.ownerScan.valueHolders, Arr.map(movedPlaced(move))),
      problems: pipe(facts.ownerScan.problems, Arr.map(movedFile(move))),
    },
    problems: pipe(facts.problems, Arr.map(movedFile(move))),
    sites: pipe(facts.sites, Arr.map(movedSite(move))),
    literals: pipe(
      facts.literals,
      Arr.map((found) => ({
        file: move(found.file),
        values: found.values,
        imports: pipe(found.imports, Arr.map(move)),
      })),
    ),
    packageName: facts.packageName,
    dependencyNames: facts.dependencyNames,
    literalSites: pipe(facts.literalSites, Arr.map(movedLiteralSite(move))),
  });

export const projectFactsJson = (
  root: string,
): Effect.Effect<Schema.Codec<ProjectFacts, string>, never, RepositoryFiles> =>
  Effect.gen(function* buildCodec() {
    const files = yield* RepositoryFiles;
    const absolute = movedFacts((file) => files.resolve(root, file));
    const relative = movedFacts((file) => files.relative(root, file));
    const located = Schema.decode<typeof ProjectFactsSchema>({
      decode: SchemaGetter.transform(absolute),
      encode: SchemaGetter.transform(relative),
    });
    return Schema.fromJsonString(ProjectFactsSchema.pipe(located));
  });
