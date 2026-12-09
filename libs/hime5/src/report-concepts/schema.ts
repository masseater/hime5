import { Schema } from "effect";

import {
  ClusterConceptSchema,
  ConceptKindSchema,
  ConceptValueSchema,
  EqualValuesClusterSchema,
  SimilarShapeClusterSchema,
} from "#/concept-report.ts";

/** @hime5 hime5.report-schema.non-owner-literal-site */
export const NonOwnerLiteralSiteSchema = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  column: Schema.Finite,
  location: Schema.String,
  value: ConceptValueSchema,
  expectedType: Schema.String,
  owners: Schema.Array(ClusterConceptSchema),
});

export type NonOwnerLiteralSite = typeof NonOwnerLiteralSiteSchema.Type;

/** @hime5 hime5.report-schema.distinct-overlap-relation */
export const DistinctOverlapRelationSchema = Schema.Enum({
  equal: "equal",
  subset: "subset",
  extension: "extension",
} as const);

export type DistinctOverlapRelation = typeof DistinctOverlapRelationSchema.Type;

/** @hime5 hime5.report-schema.distinct-overlap */
export const DistinctOverlapSchema = Schema.Struct({
  relation: DistinctOverlapRelationSchema,
  conceptId: Schema.String,
  name: Schema.String,
  package: Schema.NullOr(Schema.String),
  location: Schema.String,
});

export type DistinctOverlap = typeof DistinctOverlapSchema.Type;

/** @hime5 hime5.report-schema.distinct-value-set */
export const DistinctValueSetSchema = Schema.Struct({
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

export type DistinctValueSet = typeof DistinctValueSetSchema.Type;

/** @hime5 hime5.report-schema.inspection-report */
export const InspectionReportSchema = Schema.Struct({
  repository: Schema.String,
  similarShapes: Schema.Array(SimilarShapeClusterSchema),
  equalValues: Schema.Array(EqualValuesClusterSchema),
  nonOwnerLiterals: Schema.Array(NonOwnerLiteralSiteSchema),
  distinctValueSets: Schema.Array(DistinctValueSetSchema),
});

export type InspectionReport = typeof InspectionReportSchema.Type;

/** @hime5 hime5.report-schema.inspection-report-json */
export const InspectionReportJson = Schema.fromJsonString(InspectionReportSchema);
