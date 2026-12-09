import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";
import { basename } from "pathe";

/** @hime5 hime5.concept-report.concept-kind */
export const ConceptKindSchema = Schema.Enum({
  const: "const",
  type: "type",
  interface: "interface",
} as const);

export type ConceptKind = typeof ConceptKindSchema.Type;

/** @hime5 hime5.concept-report.concept-value-schema */
export const ConceptValueSchema = Schema.Union([Schema.String, Schema.Finite]);

export type ConceptValue = typeof ConceptValueSchema.Type;

/** @hime5 hime5.concept-report.usage-counts-schema */
export const UsageCountsSchema = Schema.Struct({
  sameFile: Schema.Finite,
  samePackage: Schema.Finite,
  otherWorkspaces: Schema.Finite,
});

export type UsageCounts = typeof UsageCountsSchema.Type;

/** @hime5 hime5.concept-report.concept-usage-schema */
export const ConceptUsageSchema = Schema.Struct({
  derivedSites: UsageCountsSchema,
  valueRefs: UsageCountsSchema,
  typedSlots: UsageCountsSchema,
});

export type ConceptUsage = typeof ConceptUsageSchema.Type;

/** @hime5 hime5.concept-report.concept-definition-schema */
export const ConceptDefinitionSchema = Schema.Struct({
  conceptId: Schema.String,
  name: Schema.String,
  kind: ConceptKindSchema,
  values: Schema.Array(ConceptValueSchema),
  properties: Schema.Array(Schema.String),
  package: Schema.NullOr(Schema.String),
  exportPaths: Schema.Array(Schema.String),
  file: Schema.String,
  line: Schema.Finite,
  column: Schema.Finite,
  location: Schema.String,
  usage: ConceptUsageSchema,
});

export type ConceptDefinition = typeof ConceptDefinitionSchema.Type;

/** @hime5 hime5.concept-report.cluster-concept-schema */
export const ClusterConceptSchema = Schema.Struct({
  conceptId: Schema.String,
  name: Schema.String,
  package: Schema.NullOr(Schema.String),
  location: Schema.String,
});

export type ClusterConcept = typeof ClusterConceptSchema.Type;

/** @hime5 hime5.concept-report.equal-values-cluster-schema */
export const EqualValuesClusterSchema = Schema.Struct({
  values: Schema.Array(ConceptValueSchema),
  concepts: Schema.Array(ClusterConceptSchema),
});

export type EqualValuesCluster = typeof EqualValuesClusterSchema.Type;

/** @hime5 hime5.concept-report.similar-shape-pair-schema */
export const SimilarShapePairSchema = Schema.Struct({
  left: Schema.String,
  right: Schema.String,
  sharedProperties: Schema.Array(Schema.String),
});

export type SimilarShapePair = typeof SimilarShapePairSchema.Type;

/** @hime5 hime5.concept-report.similar-shape-cluster-schema */
export const SimilarShapeClusterSchema = Schema.Struct({
  concepts: Schema.Array(ClusterConceptSchema),
  sharedProperties: Schema.Array(Schema.String),
  pairs: Schema.Array(SimilarShapePairSchema),
});

export type SimilarShapeCluster = typeof SimilarShapeClusterSchema.Type;

/** @hime5 hime5.concept-report.concept-clusters-schema */
export const ConceptClustersSchema = Schema.Struct({
  equalValues: Schema.Array(EqualValuesClusterSchema),
  similarShapes: Schema.Array(SimilarShapeClusterSchema),
});

export type ConceptClusters = typeof ConceptClustersSchema.Type;

/** @hime5 hime5.concept-report.concepts-report-schema */
export const ConceptsReportSchema = Schema.Struct({
  repository: Schema.String,
  concepts: Schema.Array(ConceptDefinitionSchema),
  clusters: ConceptClustersSchema,
});

export type ConceptsReport = typeof ConceptsReportSchema.Type;

/** @hime5 hime5.concept-report.concepts-report-json */
export const ConceptsReportJson = Schema.fromJsonString(ConceptsReportSchema);

/** @hime5 hime5.concept-report.declaration-suffixes */
export const DECLARATION_SUFFIXES = [".d.ts", ".d.mts", ".d.cts"] as const;

/** @hime5 hime5.concept-report.test-marker */
const TEST_MARKER = ".test.";

/** @hime5 hime5.concept-report.test-extensions */
const TEST_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts"] as const;

export const isTestFilePath = (filePath: string): boolean => {
  const name = basename(filePath);
  return (
    Str.includes(TEST_MARKER)(name) &&
    !pipe(
      DECLARATION_SUFFIXES,
      Arr.some((suffix) => Str.endsWith(suffix)(name)),
    ) &&
    pipe(
      TEST_EXTENSIONS,
      Arr.some((extension) => Str.endsWith(extension)(name)),
    )
  );
};

/** @hime5 hime5.concept-report.minimum-shared-properties */
export const MINIMUM_SHARED_PROPERTIES = 3;

/** @hime5 hime5.concept-report.minimum-shape-overlap */
export const MINIMUM_SHAPE_OVERLAP = 0.75;

const hasEnoughOverlap = (leftCount: number, rightCount: number, sharedCount: number): boolean => {
  const union = leftCount + rightCount - sharedCount;
  const smaller = Math.min(leftCount, rightCount);
  return sharedCount >= smaller || sharedCount / union >= MINIMUM_SHAPE_OVERLAP;
};

export const sharedShapeProperties = (
  leftProperties: readonly string[],
  rightProperties: readonly string[],
): Option.Option<readonly string[]> => {
  const rightSet: ReadonlySet<string> = new Set(rightProperties);
  const shared = pipe(
    leftProperties,
    Arr.filter((property) => rightSet.has(property)),
  );
  return Option.liftPredicate(
    shared,
    (items) =>
      items.length >= MINIMUM_SHARED_PROPERTIES &&
      hasEnoughOverlap(leftProperties.length, rightProperties.length, items.length),
  );
};
