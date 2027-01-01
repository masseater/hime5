import { Schema } from "effect";

/** @hime5 hime5.report-schema.concept-kind */
const ConceptKindSchema = Schema.Enum({
  const: "const",
  type: "type",
} as const);

/** @hime5 hime5.report-schema.concept-value-schema */
const ConceptValueSchema = Schema.Union([Schema.String, Schema.Finite]);

/** @hime5 hime5.report-schema.cluster-concept-schema */
const ClusterConceptSchema = Schema.Struct({
  conceptId: Schema.String,
  name: Schema.String,
  package: Schema.NullOr(Schema.String),
  location: Schema.String,
});

/** @hime5 hime5.report-schema.equal-values-cluster-schema */
const EqualValuesClusterSchema = Schema.Struct({
  values: Schema.Array(ConceptValueSchema),
  concepts: Schema.Array(ClusterConceptSchema),
});

/** @hime5 hime5.report-schema.similar-shape-pair-schema */
const SimilarShapePairSchema = Schema.Struct({
  left: Schema.String,
  right: Schema.String,
  sharedProperties: Schema.Array(Schema.String),
});

/** @hime5 hime5.report-schema.similar-shape-cluster-schema */
const SimilarShapeClusterSchema = Schema.Struct({
  concepts: Schema.Array(ClusterConceptSchema),
  sharedProperties: Schema.Array(Schema.String),
  pairs: Schema.Array(SimilarShapePairSchema),
});

/** @hime5 hime5.report-schema.non-owner-literal-site */
const NonOwnerLiteralSiteSchema = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  column: Schema.Finite,
  location: Schema.String,
  value: ConceptValueSchema,
  expectedType: Schema.String,
  owners: Schema.Array(ClusterConceptSchema),
});

/** @hime5 hime5.report-schema.distinct-overlap-relation */
const DistinctOverlapRelationSchema = Schema.Enum({
  equal: "equal",
  subset: "subset",
  extension: "extension",
} as const);

/** @hime5 hime5.report-schema.distinct-overlap */
const DistinctOverlapSchema = Schema.Struct({
  relation: DistinctOverlapRelationSchema,
  conceptId: Schema.String,
  name: Schema.String,
  package: Schema.NullOr(Schema.String),
  location: Schema.String,
});

/** @hime5 hime5.report-schema.distinct-value-set */
const DistinctValueSetSchema = Schema.Struct({
  conceptId: Schema.String,
  name: Schema.String,
  kind: ConceptKindSchema,
  package: Schema.NullOr(Schema.String),
  file: Schema.String,
  line: Schema.Finite,
  column: Schema.Finite,
  location: Schema.String,
  values: Schema.Array(ConceptValueSchema),
  reason: Schema.String,
  overlaps: Schema.Array(DistinctOverlapSchema),
});

/** @hime5 hime5.report-schema.slot-kind */
const SlotKindSchema = Schema.Enum({
  elementAccess: "element-access",
  binaryOffset: "binary-offset",
  multiplicative: "multiplicative",
  comparison: "comparison",
  fallback: "fallback",
  callArgument: "call-argument",
  propertyValue: "property-value",
  initializer: "initializer",
  other: "other",
} as const);

/** @hime5 hime5.report-schema.concept-usage-site */
const ConceptUsageSiteSchema = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  column: Schema.Finite,
  location: Schema.String,
  slotKind: SlotKindSchema,
  contextLabel: Schema.NullOr(Schema.String),
  enclosingSymbol: Schema.NullOr(Schema.String),
  expression: Schema.String,
});

/** @hime5 hime5.report-schema.mixed-role-concept */
const MixedRoleConceptSchema = Schema.Struct({
  conceptId: Schema.String,
  name: Schema.String,
  package: Schema.NullOr(Schema.String),
  location: Schema.String,
  value: ConceptValueSchema,
  slotKinds: Schema.Array(SlotKindSchema),
  sites: Schema.Array(ConceptUsageSiteSchema),
});

/** @hime5 hime5.report-schema.inspection-report */
const InspectionReportSchema = Schema.Struct({
  repository: Schema.String,
  similarShapes: Schema.Array(SimilarShapeClusterSchema),
  equalValues: Schema.Array(EqualValuesClusterSchema),
  nonOwnerLiterals: Schema.Array(NonOwnerLiteralSiteSchema),
  distinctValueSets: Schema.Array(DistinctValueSetSchema),
  mixedRoleConcepts: Schema.Array(MixedRoleConceptSchema),
});

export type InspectionReport = typeof InspectionReportSchema.Type;

/** @hime5 hime5.report-schema.inspection-report-json */
export const InspectionReportJson = Schema.fromJsonString(InspectionReportSchema);
