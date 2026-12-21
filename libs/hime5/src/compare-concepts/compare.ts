import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { valueKey } from "@r_masseater/repo-kit/values";
import {
  Array as Arr,
  Effect,
  Number as Num,
  Option,
  Order,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { hasStringValue } from "#/check-concepts/index.ts";
import {
  ConceptKindSchema,
  ConceptsReportJson,
  ConceptValueSchema,
  sharedShapeProperties,
} from "#/concept-report.ts";
import type { ConceptDefinition, ConceptsReport, ConceptValue } from "#/concept-report.ts";

/** @hime5 hime5.compare-concepts.match-kind */
export const MatchKindSchema = Schema.Enum({
  exact: "exact",
  overlap: "overlap",
} as const);

export type MatchKind = typeof MatchKindSchema.Type;

/** @hime5 hime5.compare-concepts.source-summary-schema */
export const CompareSourceSchema = Schema.Struct({
  source: Schema.String,
  repository: Schema.String,
  conceptCount: Schema.Finite,
});

export type CompareSource = typeof CompareSourceSchema.Type;

/** @hime5 hime5.compare-concepts.concept-ref-schema */
export const ComparedConceptRefSchema = Schema.Struct({
  source: Schema.String,
  repository: Schema.String,
  conceptId: Schema.String,
  name: Schema.String,
  package: Schema.NullOr(Schema.String),
  location: Schema.String,
});

export type ComparedConceptRef = typeof ComparedConceptRefSchema.Type;

/** @hime5 hime5.compare-concepts.duplicate-concept-schema */
export const DuplicateConceptSchema = Schema.Struct({
  conceptId: Schema.String,
  occurrences: Schema.Array(ComparedConceptRefSchema),
});

export type DuplicateConcept = typeof DuplicateConceptSchema.Type;

/** @hime5 hime5.compare-concepts.value-match-schema */
export const ValueMatchPairSchema = Schema.Struct({
  left: ComparedConceptRefSchema,
  right: ComparedConceptRefSchema,
  matchKind: MatchKindSchema,
  sharedValues: Schema.Array(ConceptValueSchema),
  overlapRatio: Schema.Finite,
});

export type ValueMatchPair = typeof ValueMatchPairSchema.Type;

/** @hime5 hime5.compare-concepts.shape-match-schema */
export const ShapeMatchPairSchema = Schema.Struct({
  left: ComparedConceptRefSchema,
  right: ComparedConceptRefSchema,
  matchKind: MatchKindSchema,
  sharedProperties: Schema.Array(Schema.String),
  overlapRatio: Schema.Finite,
});

export type ShapeMatchPair = typeof ShapeMatchPairSchema.Type;

/** @hime5 hime5.compare-concepts.glossary-candidate-schema */
export const GlossaryCandidateSchema = Schema.Struct({
  value: Schema.String,
  repositoryCount: Schema.Finite,
  constants: Schema.Array(ComparedConceptRefSchema),
});

export type GlossaryCandidate = typeof GlossaryCandidateSchema.Type;

/** @hime5 hime5.compare-concepts.compare-report-schema */
export const CompareReportSchema = Schema.Struct({
  sources: Schema.Array(CompareSourceSchema),
  duplicateConceptIds: Schema.Array(DuplicateConceptSchema),
  matchingValues: Schema.Array(ValueMatchPairSchema),
  matchingShapes: Schema.Array(ShapeMatchPairSchema),
  glossaryCandidates: Schema.Array(GlossaryCandidateSchema),
});

export type CompareReport = typeof CompareReportSchema.Type;

/** @hime5 hime5.compare-concepts.compare-report-json */
export const CompareReportJson = Schema.fromJsonString(CompareReportSchema);

/** @hime5 hime5.compare-concepts.labeled-report */
export interface LabeledReport {
  readonly source: string;
  readonly report: ConceptsReport;
}

/** @hime5 hime5.compare-concepts.indexed-concept */
interface IndexedConcept {
  readonly source: string;
  readonly repository: string;
  readonly concept: ConceptDefinition;
}

/** @hime5 hime5.compare-concepts.ordered-pair */
interface OrderedPair {
  readonly left: ComparedConceptRef;
  readonly right: ComparedConceptRef;
  readonly overlapRatio: number;
}

/** @hime5 hime5.compare-concepts.minimum-shared-values */
const MINIMUM_SHARED_VALUES = 2;

/** @hime5 hime5.compare-concepts.single-shared-value */
const SINGLE_SHARED_VALUE = 1;

/** @hime5 hime5.compare-concepts.minimum-glossary-repositories */
const MINIMUM_GLOSSARY_REPOSITORIES = 3;

/** @hime5 hime5.compare-concepts.minimum-value-overlap */
const MINIMUM_VALUE_OVERLAP = 0.75;

/** @hime5 hime5.compare-concepts.minimum-duplicate-sources */
const MINIMUM_DUPLICATE_SOURCES = 2;

/** @hime5 hime5.compare-concepts.next-offset */
const NEXT_OFFSET = 1;

/** @hime5 hime5.compare-concepts.ratio-digits */
const RATIO_DIGITS = 3;

const roundRatio = (ratio: number): number => Num.round(ratio, RATIO_DIGITS);

const matchKindFor = (sharedCount: number, unionCount: number): MatchKind => {
  if (sharedCount === unionCount) {
    return MatchKindSchema.enums.exact;
  }
  return MatchKindSchema.enums.overlap;
};

const toRef = ({ source, repository, concept }: IndexedConcept): ComparedConceptRef => ({
  source,
  repository,
  conceptId: concept.conceptId,
  name: concept.name,
  package: concept.package,
  location: concept.location,
});

const refOrder = Order.combine(
  Order.mapInput(Order.String, (ref: ComparedConceptRef) => ref.source),
  Order.combine(
    Order.mapInput(Order.String, (ref: ComparedConceptRef) => ref.conceptId),
    Order.mapInput(Order.String, (ref: ComparedConceptRef) => ref.location),
  ),
);

const duplicateOrder = Order.mapInput(
  Order.String,
  (duplicate: DuplicateConcept) => duplicate.conceptId,
);

const groupByConceptId = (
  entries: readonly IndexedConcept[],
): ReadonlyMap<string, readonly IndexedConcept[]> => {
  const byId = new Map<string, IndexedConcept[]>();
  for (const entry of entries) {
    const id = entry.concept.conceptId;
    Option.match(Option.fromUndefinedOr(byId.get(id)), {
      onNone: () => {
        byId.set(id, [entry]);
      },
      onSome: (group) => {
        group.push(entry);
      },
    });
  }
  return byId;
};

const toDuplicateConcept = (
  conceptId: string,
  group: readonly IndexedConcept[],
): Option.Option<DuplicateConcept> => {
  const distinctSources = new Set(
    pipe(
      group,
      Arr.map((entry) => entry.source),
    ),
  );
  const refs = pipe(group, Arr.map(toRef));
  const occurrences = Arr.sort(refs, refOrder);
  return Option.liftPredicate(
    { conceptId, occurrences },
    () => distinctSources.size >= MINIMUM_DUPLICATE_SOURCES,
  );
};

const duplicateConceptIdsOf = (entries: readonly IndexedConcept[]): readonly DuplicateConcept[] => {
  const grouped = [...groupByConceptId(entries).entries()];
  const duplicates = Arr.getSomes(
    pipe(
      grouped,
      Arr.map(([conceptId, group]) => toDuplicateConcept(conceptId, group)),
    ),
  );
  return Arr.sort(duplicates, duplicateOrder);
};

const hasValueOverlap = (leftCount: number, rightCount: number, sharedCount: number): boolean => {
  const union = leftCount + rightCount - sharedCount;
  const smaller = Math.min(leftCount, rightCount);
  return sharedCount >= smaller || sharedCount / union >= MINIMUM_VALUE_OVERLAP;
};

const isSingleValueMatch = (
  left: IndexedConcept,
  right: IndexedConcept,
  shared: readonly ConceptValue[],
): boolean =>
  shared.length === SINGLE_SHARED_VALUE &&
  hasStringValue(shared) &&
  left.concept.values.length === SINGLE_SHARED_VALUE &&
  right.concept.values.length === SINGLE_SHARED_VALUE &&
  left.concept.conceptId !== right.concept.conceptId;

const valueMatchOf = (
  left: IndexedConcept,
  right: IndexedConcept,
): Option.Option<ValueMatchPair> => {
  const leftValues = left.concept.values;
  const rightValues = right.concept.values;
  const rightKeys: ReadonlySet<string> = new Set(pipe(rightValues, Arr.map(valueKey)));
  const sharedValues: readonly ConceptValue[] = pipe(
    leftValues,
    Arr.filter((value) => rightKeys.has(valueKey(value))),
  );
  const union = leftValues.length + rightValues.length - sharedValues.length;
  return Option.liftPredicate(
    sharedValues,
    (shared) =>
      isSingleValueMatch(left, right, shared) ||
      (shared.length >= MINIMUM_SHARED_VALUES &&
        hasValueOverlap(leftValues.length, rightValues.length, shared.length)),
  ).pipe(
    Option.map((shared) => ({
      left: toRef(left),
      right: toRef(right),
      matchKind: matchKindFor(shared.length, union),
      sharedValues: shared,
      overlapRatio: roundRatio(shared.length / union),
    })),
  );
};

const shapeMatchOf = (left: IndexedConcept, right: IndexedConcept): Option.Option<ShapeMatchPair> =>
  sharedShapeProperties(left.concept.properties, right.concept.properties).pipe(
    Option.map((sharedProperties) => {
      const union =
        left.concept.properties.length + right.concept.properties.length - sharedProperties.length;
      return {
        left: toRef(left),
        right: toRef(right),
        matchKind: matchKindFor(sharedProperties.length, union),
        sharedProperties,
        overlapRatio: roundRatio(sharedProperties.length / union),
      } satisfies ShapeMatchPair;
    }),
  );

const orderedPairOrder: Order.Order<OrderedPair> = Order.combine(
  Order.mapInput(Order.Number, (pair: OrderedPair) => -pair.overlapRatio),
  Order.combine(
    Order.mapInput(Order.String, (pair: OrderedPair) => pair.left.conceptId),
    Order.mapInput(Order.String, (pair: OrderedPair) => pair.right.conceptId),
  ),
);

const hasLetter = (value: string): boolean => {
  const lower: string = Str.toLowerCase(value);
  return lower !== Str.toUpperCase(value);
};

const glossaryCandidateOf = (
  value: string,
  entries: readonly IndexedConcept[],
): Option.Option<GlossaryCandidate> => {
  const repositories = new Set(
    pipe(
      entries,
      Arr.map((entry) => entry.repository),
    ),
  );
  const refs = pipe(entries, Arr.map(toRef));
  const constants = Arr.sort(refs, refOrder);
  return Option.liftPredicate(
    { value, repositoryCount: repositories.size, constants },
    () => repositories.size >= MINIMUM_GLOSSARY_REPOSITORIES,
  );
};

const glossaryCandidateOrder: Order.Order<GlossaryCandidate> = Order.combine(
  Order.mapInput(Order.Number, (candidate: GlossaryCandidate) => -candidate.repositoryCount),
  Order.mapInput(Order.String, (candidate: GlossaryCandidate) => candidate.value),
);

const glossaryCandidatesOf = (entries: readonly IndexedConcept[]): readonly GlossaryCandidate[] => {
  const byValue = new Map<string, IndexedConcept[]>();
  for (const entry of entries) {
    if (entry.concept.kind === ConceptKindSchema.enums.const) {
      const values = pipe(
        entry.concept.values,
        Arr.filter((value): value is string => typeof value === "string" && hasLetter(value)),
        Arr.dedupe,
      );
      for (const value of values) {
        byValue.getOrInsert(value, []).push(entry);
      }
    }
  }
  const candidates = pipe(
    [...byValue.entries()],
    Arr.map(([value, group]) => glossaryCandidateOf(value, group)),
    Arr.getSomes,
  );
  return Arr.sort(candidates, glossaryCandidateOrder);
};

const crossSourcePairsOf = (
  indexed: readonly IndexedConcept[],
): readonly (readonly [IndexedConcept, IndexedConcept])[] =>
  pipe(
    indexed,
    Arr.flatMap((left, index) =>
      pipe(
        Arr.drop(indexed, index + NEXT_OFFSET),
        Arr.filter((right) => right.source !== left.source),
        Arr.map((right) => [left, right] as const),
      ),
    ),
  );

export const compareConceptReports = (reports: readonly LabeledReport[]): CompareReport => {
  const sources: readonly CompareSource[] = pipe(
    reports,
    Arr.map(({ source, report }) => ({
      source,
      repository: report.repository,
      conceptCount: report.concepts.length,
    })),
  );
  const indexed: readonly IndexedConcept[] = pipe(
    reports,
    Arr.flatMap(({ source, report }) =>
      pipe(
        report.concepts,
        Arr.map((concept) => ({ source, repository: report.repository, concept })),
      ),
    ),
  );
  const pairs = crossSourcePairsOf(indexed);
  const matchingValues = Arr.getSomes(
    pipe(
      pairs,
      Arr.map(([left, right]) => valueMatchOf(left, right)),
    ),
  );
  const matchingShapes = Arr.getSomes(
    pipe(
      pairs,
      Arr.map(([left, right]) => shapeMatchOf(left, right)),
    ),
  );
  return {
    sources,
    duplicateConceptIds: duplicateConceptIdsOf(indexed),
    matchingValues: Arr.sort(matchingValues, orderedPairOrder),
    matchingShapes: Arr.sort(matchingShapes, orderedPairOrder),
    glossaryCandidates: glossaryCandidatesOf(indexed),
  };
};

const readConceptReportFile = Effect.fn(function* readConceptReportFile(filePath: string) {
  const files = yield* RepositoryFiles;
  const resolved = files.resolve(filePath);
  const content = yield* files.readFile(resolved);
  if (Option.isNone(content)) {
    return yield* Effect.fail(`Could not read concept report file: ${filePath}`);
  }
  const decoded = yield* Schema.decodeEffect(ConceptsReportJson)(content.value).pipe(
    Effect.mapError((error) => `Invalid concept report JSON in ${filePath}: ${String(error)}`),
  );
  return { source: filePath, report: decoded } satisfies LabeledReport;
});

export const compareConceptFiles = Effect.fn(function* compareConceptFiles(
  filePaths: readonly string[],
) {
  const reports = yield* Effect.forEach(filePaths, readConceptReportFile, { concurrency: 1 });
  return compareConceptReports(reports);
});
