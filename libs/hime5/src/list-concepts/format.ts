import { formatValues } from "@r_masseater/repo-kit/values";
import { Array as Arr, Schema, pipe } from "effect";
import type { Effect } from "effect";

import { ConceptsReportJson } from "#/concept-report.ts";
import type {
  ClusterConcept,
  ConceptDefinition,
  ConceptsReport,
  EqualValuesCluster,
  SimilarShapeCluster,
  UsageCounts,
} from "#/concept-report.ts";

const formatCounts = (counts: UsageCounts): string =>
  `${String(counts.sameFile)}/${String(counts.samePackage)}/${String(counts.otherWorkspaces)}`;

const exportsSegment = (exportPaths: readonly string[]): string => {
  if (Arr.isReadonlyArrayNonEmpty(exportPaths)) {
    return ` exports=[${Arr.join(exportPaths, ", ")}]`;
  }
  return "";
};

const valuesSegment = (values: ConceptDefinition["values"]): string => {
  if (Arr.isReadonlyArrayNonEmpty(values)) {
    return ` values=[${formatValues(values)}]`;
  }
  return "";
};

const formatConceptLine = (concept: ConceptDefinition): string => {
  const pkg = concept.package ?? "-";
  const usageText = ` usage(file/pkg/ws): derived=${formatCounts(concept.usage.derivedSites)} refs=${formatCounts(concept.usage.valueRefs)} slots=${formatCounts(concept.usage.typedSlots)}`;
  return `${concept.conceptId} (${concept.kind} ${concept.name}, ${pkg}, ${concept.location})${exportsSegment(concept.exportPaths)}${valuesSegment(concept.values)}${usageText}`;
};

const formatClusterMembers = (concepts: readonly ClusterConcept[]): string =>
  pipe(
    concepts,
    Arr.map((concept) => `${concept.conceptId} (${concept.location})`),
    Arr.join(", "),
  );

const equalValueLines = (clusters: readonly EqualValuesCluster[]): readonly string[] => {
  if (!Arr.isReadonlyArrayNonEmpty(clusters)) {
    return [];
  }
  return [
    "",
    `Equal-value clusters (${String(clusters.length)}):`,
    ...pipe(
      clusters,
      Arr.map(
        (cluster) =>
          `- [${formatValues(cluster.values)}]: ${formatClusterMembers(cluster.concepts)}`,
      ),
    ),
  ];
};

const similarShapeLines = (clusters: readonly SimilarShapeCluster[]): readonly string[] => {
  if (!Arr.isReadonlyArrayNonEmpty(clusters)) {
    return [];
  }
  return [
    "",
    `Similar-shape clusters (${String(clusters.length)}):`,
    ...pipe(
      clusters,
      Arr.map(
        (cluster) =>
          `- ${formatClusterMembers(cluster.concepts)}: ${Arr.join(cluster.sharedProperties, "; ")}`,
      ),
    ),
  ];
};

export const formatConceptsReport = (report: ConceptsReport): string =>
  Arr.join(
    [
      `Concepts (${String(report.concepts.length)}):`,
      ...pipe(report.concepts, Arr.map(formatConceptLine)),
      ...equalValueLines(report.clusters.equalValues),
      ...similarShapeLines(report.clusters.similarShapes),
    ],
    "\n",
  );

export const encodeConceptsReportJson = (
  report: ConceptsReport,
): Effect.Effect<string, Schema.SchemaError> => Schema.encodeEffect(ConceptsReportJson)(report);
