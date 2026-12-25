import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, SchemaGetter, String as Str, pipe } from "effect";

import { ConceptKindSchema } from "#/concept-report.ts";
import { problemsCodec } from "#/repo-kit/index.ts";
import type { Problem } from "#/repo-kit/index.ts";

import type { FileFacts } from "./free-literals.ts";
import type { Settled, SiteOutcome } from "./overlaps.ts";
import type { Owner, OwnerScan } from "./owners.ts";
import { NO_TAG_CHANGES } from "./tag-changes.ts";
import type { TagChanges } from "./tag-changes.ts";

/** @hime5 hime5.facts.project-facts */
export interface ProjectFacts {
  readonly files: readonly string[];
  readonly ownerScan: OwnerScan;
  readonly problems: readonly Problem[];
  readonly sites: readonly SiteOutcome[];
  readonly literals: readonly FileFacts[];
  readonly tagChanges: TagChanges;
}

/** @hime5 hime5.facts.no-facts */
export const NO_FACTS: ProjectFacts = {
  files: [],
  ownerScan: { concepts: [], owners: [], distinctCandidates: [], valueHolders: [], problems: [] },
  problems: [],
  sites: [],
  literals: [],
  tagChanges: NO_TAG_CHANGES,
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
  problems: problemsCodec().to,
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

/** @hime5 hime5.facts.tag-place-fields */
const tagPlaceFields = {
  file: Schema.String,
  line: Schema.Int,
  column: Schema.Int,
  fix: Schema.OptionFromNullOr(
    Schema.Struct({ range: Schema.Tuple([Schema.Int, Schema.Int]), text: Schema.String }),
  ),
};

/** @hime5 hime5.facts.tag-changes-schema */
const TagChangesSchema = Schema.Struct({
  missing: Schema.Array(
    Schema.Struct({
      ...tagPlaceFields,
      name: Schema.String,
      conceptId: Schema.String,
      digest: Schema.String,
      blocker: MaybeString,
    }),
  ),
  derived: Schema.Array(Schema.Struct(tagPlaceFields)),
});

/** @hime5 hime5.facts.project-facts-schema */
const ProjectFactsSchema = Schema.Struct({
  files: Strings,
  ownerScan: Schema.Struct({
    concepts: Schema.Array(ConceptSchema),
    owners: Schema.Array(OwnerSchema),
    distinctCandidates: Schema.Array(DistinctCandidateSchema),
    valueHolders: Schema.Array(ValueHolderSchema),
    problems: problemsCodec().to,
  }),
  problems: problemsCodec().to,
  sites: Schema.Array(SiteOutcomeSchema),
  literals: Schema.Array(Schema.Struct({ file: Schema.String, values: Strings, imports: Strings })),
  tagChanges: TagChangesSchema,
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

const movedFacts =
  (move: Move) =>
  (facts: ProjectFacts): ProjectFacts => ({
    files: pipe(facts.files, Arr.map(move)),
    ownerScan: {
      concepts: pipe(facts.ownerScan.concepts, Arr.map(movedPlaced(move))),
      owners: pipe(facts.ownerScan.owners, Arr.map(movedOwner(move))),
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
    tagChanges: {
      missing: pipe(facts.tagChanges.missing, Arr.map(movedFile(move))),
      derived: pipe(facts.tagChanges.derived, Arr.map(movedFile(move))),
    },
  });

export const locatedFacts = (
  root: string,
): Effect.Effect<
  Schema.Codec<ProjectFacts, typeof ProjectFactsSchema.Encoded>,
  never,
  RepositoryFiles
> =>
  Effect.gen(function* buildCodec() {
    const files = yield* RepositoryFiles;
    const absolute = movedFacts((file) => files.resolve(root, file));
    const relative = movedFacts((file) => files.relative(root, file));
    return ProjectFactsSchema.pipe(
      Schema.decode<typeof ProjectFactsSchema>({
        decode: SchemaGetter.transform(absolute),
        encode: SchemaGetter.transform(relative),
      }),
    );
  });

export const projectFactsJson = (
  root: string,
): Effect.Effect<Schema.Codec<ProjectFacts, string>, never, RepositoryFiles> =>
  locatedFacts(root).pipe(Effect.map(Schema.fromJsonString));
