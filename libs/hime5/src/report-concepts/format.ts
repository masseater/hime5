import { formatValues } from "@r_masseater/repo-kit/values";
import { Array as Arr, Schema, pipe } from "effect";
import type { Effect } from "effect";

import type { ClusterConcept, EqualValuesCluster, SimilarShapeCluster } from "#/concept-report.ts";

import { InspectionReportJson } from "./schema.ts";
import type {
  DistinctOverlap,
  DistinctValueSet,
  InspectionReport,
  NonOwnerLiteralSite,
} from "./schema.ts";

const formatMembers = (concepts: readonly ClusterConcept[]): string =>
  pipe(
    concepts,
    Arr.map((concept) => `${concept.conceptId} (${concept.location})`),
    Arr.join(", "),
  );

const formatOverlaps = (overlaps: readonly DistinctOverlap[]): string =>
  pipe(
    overlaps,
    Arr.map((overlap) => `${overlap.relation}:${overlap.conceptId} (${overlap.location})`),
    Arr.join(", "),
  );

const formatSimilarSection = (clusters: readonly SimilarShapeCluster[]): readonly string[] => [
  `Similar shapes (${String(clusters.length)}):`,
  ...pipe(
    clusters,
    Arr.map(
      (cluster) =>
        `- ${formatMembers(cluster.concepts)}: ${Arr.join(cluster.sharedProperties, "; ")}`,
    ),
  ),
];

const formatEqualValuesSection = (clusters: readonly EqualValuesCluster[]): readonly string[] => [
  `Equal value sets (${String(clusters.length)}):`,
  ...pipe(
    clusters,
    Arr.map((cluster) => `- [${formatValues(cluster.values)}]: ${formatMembers(cluster.concepts)}`),
  ),
];

const formatNonOwnerLiteralsSection = (
  sites: readonly NonOwnerLiteralSite[],
): readonly string[] => [
  `Owner literals in non-owner positions (${String(sites.length)}):`,
  ...pipe(
    sites,
    Arr.map(
      (site) =>
        `- ${site.location} ${formatValues([site.value])} (expected ${site.expectedType}) -> ${formatMembers(site.owners)}`,
    ),
  ),
];

const formatDistinctSection = (entries: readonly DistinctValueSet[]): readonly string[] => [
  `Distinct value sets (${String(entries.length)}):`,
  ...pipe(
    entries,
    Arr.map(
      (entry) =>
        `- ${entry.conceptId} (${entry.location}) [${formatValues(entry.values)}] overlaps [${formatOverlaps(entry.overlaps)}] — ${entry.reason}`,
    ),
  ),
];

export const formatInspectionReport = (report: InspectionReport): string =>
  Arr.join(
    [
      ...formatSimilarSection(report.similarShapes),
      "",
      ...formatEqualValuesSection(report.equalValues),
      "",
      ...formatNonOwnerLiteralsSection(report.nonOwnerLiterals),
      "",
      ...formatDistinctSection(report.distinctValueSets),
    ],
    "\n",
  );

export const encodeInspectionReportJson = (
  report: InspectionReport,
): Effect.Effect<string, Schema.SchemaError> => Schema.encodeEffect(InspectionReportJson)(report);
