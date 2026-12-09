import { formatValues } from "@r_masseater/repo-kit/values";
import { Array as Arr, Schema, pipe } from "effect";
import type { Effect } from "effect";

import { CompareReportJson } from "./compare.ts";
import type {
  CompareReport,
  ComparedConceptRef,
  DuplicateConcept,
  ShapeMatchPair,
  ValueMatchPair,
} from "./compare.ts";

const describeRef = (ref: ComparedConceptRef): string =>
  `${ref.conceptId} [${ref.repository}] (${ref.location})`;

const duplicateLines = (duplicates: readonly DuplicateConcept[]): readonly string[] => [
  "",
  `Duplicate conceptIds (${String(duplicates.length)}):`,
  ...pipe(
    duplicates,
    Arr.map((duplicate) => {
      const locations = pipe(
        duplicate.occurrences,
        Arr.map((ref) => `${ref.repository}:${ref.location}`),
        Arr.join(", "),
      );
      return `- ${duplicate.conceptId}: ${locations}`;
    }),
  ),
];

const valueMatchLines = (matches: readonly ValueMatchPair[]): readonly string[] => [
  "",
  `Matching value sets (${String(matches.length)}):`,
  ...pipe(
    matches,
    Arr.map(
      (match) =>
        `- [${match.matchKind} ${String(match.overlapRatio)}] ${describeRef(match.left)} ~ ${describeRef(match.right)}: ${formatValues(match.sharedValues)}`,
    ),
  ),
];

const shapeMatchLines = (matches: readonly ShapeMatchPair[]): readonly string[] => [
  "",
  `Matching shapes (${String(matches.length)}):`,
  ...pipe(
    matches,
    Arr.map(
      (match) =>
        `- [${match.matchKind} ${String(match.overlapRatio)}] ${describeRef(match.left)} ~ ${describeRef(match.right)}: ${Arr.join(match.sharedProperties, "; ")}`,
    ),
  ),
];

export const formatCompareReport = (report: CompareReport): string =>
  Arr.join(
    [
      `Compared ${String(report.sources.length)} concept reports:`,
      ...pipe(
        report.sources,
        Arr.map(
          (source) =>
            `- ${source.repository} (${source.source}): ${String(source.conceptCount)} concepts`,
        ),
      ),
      ...duplicateLines(report.duplicateConceptIds),
      ...valueMatchLines(report.matchingValues),
      ...shapeMatchLines(report.matchingShapes),
    ],
    "\n",
  );

export const encodeCompareReportJson = (
  report: CompareReport,
): Effect.Effect<string, Schema.SchemaError> => Schema.encodeEffect(CompareReportJson)(report);
