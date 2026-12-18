import { listConfigFiles, openWorkspace } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { isSubsetOf, sameValues } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Effect, Option, Order, pipe } from "effect";

import { overlapsOfCandidate, scanOwners } from "#/check-concepts/index.ts";
import type { OwnerScan, RawDistinctCandidate, ValueHolder } from "#/check-concepts/index.ts";
import { isTestFilePath } from "#/concept-report.ts";
import { scanConceptClusters } from "#/list-concepts/index.ts";

import { collectNonOwnerLiterals } from "./non-owner-literals.ts";
import { DistinctOverlapRelationSchema } from "./schema.ts";
import type {
  DistinctOverlap,
  DistinctOverlapRelation,
  DistinctValueSet,
  InspectionReport,
} from "./schema.ts";

const byConceptId = Order.mapInput(Order.String, (item: DistinctOverlap) => item.conceptId);

const distinctEntryOrder = Order.combine(
  Order.mapInput(Order.String, (entry: DistinctValueSet) => entry.conceptId),
  Order.mapInput(Order.String, (entry: DistinctValueSet) => entry.location),
);

const relationOf = (
  candidateValues: readonly Value[],
  holderValues: readonly Value[],
): DistinctOverlapRelation => {
  if (sameValues(candidateValues, holderValues)) {
    return DistinctOverlapRelationSchema.enums.equal;
  }
  if (isSubsetOf(candidateValues, holderValues)) {
    return DistinctOverlapRelationSchema.enums.subset;
  }
  return DistinctOverlapRelationSchema.enums.extension;
};

const toDistinctOverlap =
  (candidate: RawDistinctCandidate, relative: (file: string) => string) =>
  (holder: ValueHolder): DistinctOverlap => ({
    relation: relationOf(candidate.values, holder.values),
    conceptId: holder.conceptId,
    name: holder.name,
    package: Option.getOrNull(holder.packageName),
    location: `${relative(holder.file)}:${String(holder.line)}:${String(holder.column)}`,
  });

const collectDistinctValueSets = (
  ownerScan: OwnerScan,
  relative: (file: string) => string,
): readonly DistinctValueSet[] => {
  const entries = pipe(
    ownerScan.distinctCandidates,
    Arr.filter((candidate) => !isTestFilePath(candidate.file)),
    Arr.flatMap((candidate): readonly DistinctValueSet[] => {
      const matched = overlapsOfCandidate(candidate, ownerScan.valueHolders);
      if (Arr.isReadonlyArrayEmpty(matched)) {
        return [];
      }
      const file = relative(candidate.file);
      const mappedOverlaps = pipe(matched, Arr.map(toDistinctOverlap(candidate, relative)));
      return [
        {
          conceptId: candidate.conceptId,
          name: candidate.name,
          kind: candidate.kind,
          package: Option.getOrNull(candidate.packageName),
          file,
          line: candidate.line,
          column: candidate.column,
          location: `${file}:${String(candidate.line)}:${String(candidate.column)}`,
          values: candidate.values,
          reason: candidate.reason,
          overlaps: Arr.sort(mappedOverlaps, byConceptId),
        },
      ];
    }),
  );
  return Arr.sort(entries, distinctEntryOrder);
};

export const reportRepository = Effect.fn("reportRepository")(function* reportRepository(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const workspace = yield* openWorkspace(root);
  const configPaths = yield* listConfigFiles(root);
  const ownerScan = yield* scanOwners(workspace, configPaths);
  const clusters = yield* scanConceptClusters(workspace, configPaths);
  const nonOwnerLiterals = yield* collectNonOwnerLiterals(workspace, configPaths, ownerScan);
  const relative = (file: string): string => files.relative(root, file);
  const distinctValueSets = collectDistinctValueSets(ownerScan, relative);
  return {
    repository: files.basename(root),
    similarShapes: clusters.similarShapes,
    equalValues: clusters.equalValues,
    nonOwnerLiterals,
    distinctValueSets,
  } satisfies InspectionReport;
}, Effect.scoped);
