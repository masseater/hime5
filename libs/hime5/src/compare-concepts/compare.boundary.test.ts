import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Exit, Option, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { ConceptsReportJson } from "#/concept-report.ts";
import type { ConceptDefinition, ConceptsReport } from "#/concept-report.ts";

import { CompareReportJson, compareConceptFiles, compareConceptReports } from "./compare.ts";
import { encodeCompareReportJson, formatCompareReport } from "./format.ts";

/** @hime5 hime5.test.compare-concepts.empty-usage */
const EMPTY_USAGE = {
  derivedSites: { sameFile: 0, samePackage: 0, otherWorkspaces: 0 },
  valueRefs: { sameFile: 0, samePackage: 0, otherWorkspaces: 0 },
  typedSlots: { sameFile: 0, samePackage: 0, otherWorkspaces: 0 },
};

/** @hime5 hime5.test.compare-concepts.duplicate-count */
const DUPLICATE_OCCURRENCES = 2;

const makeConcept = (
  partial: Pick<ConceptDefinition, "conceptId" | "name" | "kind" | "file"> & {
    readonly values?: readonly (string | number)[];
    readonly properties?: readonly string[];
    readonly package?: string | null;
  },
): ConceptDefinition => ({
  conceptId: partial.conceptId,
  name: partial.name,
  kind: partial.kind,
  values: partial.values ?? [],
  properties: partial.properties ?? [],
  package: partial.package ?? "@fixture/pkg",
  exportPaths: [],
  file: partial.file,
  line: 1,
  column: 1,
  location: `${partial.file}:1:1`,
  usage: EMPTY_USAGE,
});

const makeReport = (
  repository: string,
  concepts: readonly ConceptDefinition[],
): ConceptsReport => ({
  repository,
  concepts,
  clusters: { equalValues: [], similarShapes: [] },
});

/** @hime5 hime5.test.compare-concepts.repo-a */
const REPO_A = makeReport("repo-a", [
  makeConcept({
    conceptId: "shared.status",
    name: "STATUSES",
    kind: "const",
    file: "src/status.ts",
    values: ["draft", "published", "archived"],
  }),
  makeConcept({
    conceptId: "repo-a.theme",
    name: "THEMES",
    kind: "const",
    file: "src/theme.ts",
    values: ["light", "dark"],
  }),
  makeConcept({
    conceptId: "repo-a.item",
    name: "Item",
    kind: "interface",
    file: "src/item.ts",
    properties: ["count: number", "id: string", "name: string"],
  }),
  makeConcept({
    conceptId: "repo-a.unrelated",
    name: "Unrelated",
    kind: "const",
    file: "src/other.ts",
    values: ["alpha", "beta", "gamma", "delta"],
  }),
]);

/** @hime5 hime5.test.compare-concepts.repo-b */
const REPO_B = makeReport("repo-b", [
  makeConcept({
    conceptId: "shared.status",
    name: "ORDER_STATUS",
    kind: "const",
    file: "src/order.ts",
    values: ["draft", "published"],
  }),
  makeConcept({
    conceptId: "repo-b.color-mode",
    name: "COLOR_MODES",
    kind: "const",
    file: "src/mode.ts",
    values: ["dark", "light"],
  }),
  makeConcept({
    conceptId: "repo-b.entry",
    name: "Entry",
    kind: "type",
    file: "src/entry.ts",
    properties: ["count: number", "extra: boolean", "id: string", "name: string"],
  }),
  makeConcept({
    conceptId: "repo-b.disjoint",
    name: "Disjoint",
    kind: "const",
    file: "src/disjoint.ts",
    values: ["alpha", "zeta", "eta", "theta"],
  }),
]);

/** @hime5 hime5.test.compare-concepts.no-occurrences */
const NO_OCCURRENCES = 0;

const expectCompareSummary = (result: Readonly<ReturnType<typeof compareConceptReports>>): void => {
  const duplicateOccurrences = Arr.head(result.duplicateConceptIds).pipe(
    Option.map((duplicate) => duplicate.occurrences.length),
    Option.getOrElse(() => NO_OCCURRENCES),
  );
  const firstShapeProps = Arr.head(result.matchingShapes).pipe(
    Option.map((pair) => pair.sharedProperties),
    Option.getOrElse((): readonly string[] => []),
  );

  expect(
    pipe(
      result.duplicateConceptIds,
      Arr.map((duplicate) => duplicate.conceptId),
    ),
  ).toStrictEqual(["shared.status"]);
  expect(duplicateOccurrences).toBe(DUPLICATE_OCCURRENCES);
  expect(
    pipe(
      result.matchingValues,
      Arr.map((pair) => [pair.left.conceptId, pair.right.conceptId, pair.matchKind] as const),
    ),
  ).toStrictEqual([
    ["repo-a.theme", "repo-b.color-mode", "exact"],
    ["shared.status", "shared.status", "overlap"],
  ]);
  expect(
    pipe(
      result.matchingShapes,
      Arr.map((pair) => [pair.left.conceptId, pair.right.conceptId, pair.matchKind] as const),
    ),
  ).toStrictEqual([["repo-a.item", "repo-b.entry", "overlap"]]);
  expect(firstShapeProps).toStrictEqual(["count: number", "id: string", "name: string"]);
};

const expectFormattedCompare = (formatted: string): void => {
  expect(formatted).toContain("Duplicate conceptIds (1):");
  expect(formatted).toContain("Matching value sets (2):");
  expect(formatted).toContain("Matching shapes (1):");
};

/** @hime5 hime5.test.compare-concepts.detects-duplicates-and-overlaps */
const detectsDuplicatesAndOverlaps = Effect.gen(function* detectsDuplicatesAndOverlaps() {
  const files = yield* RepositoryFiles;
  const encodeReport = Schema.encodeEffect(ConceptsReportJson);
  const root = yield* directoryWith({
    "a.json": yield* encodeReport(REPO_A),
    "b.json": yield* encodeReport(REPO_B),
  });
  const result = yield* compareConceptFiles([
    files.join(root, "a.json"),
    files.join(root, "b.json"),
  ]);
  const encoded = yield* encodeCompareReportJson(result);
  const decoded = yield* Schema.decodeEffect(CompareReportJson)(encoded);

  expectCompareSummary(result);
  expectFormattedCompare(formatCompareReport(result));

  expect(decoded).toStrictEqual(result);
});

/** @hime5 hime5.test.compare-concepts.rejects-invalid-report-json */
const rejectsInvalidReportJson = Effect.gen(function* rejectsInvalidReportJson() {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith({ "bad.json": '{"repository": 123}' });
  const badPath = files.join(root, "bad.json");
  const exit = yield* Effect.exit(compareConceptFiles([badPath, badPath]));

  expect(Exit.isFailure(exit)).toBe(true);
});

/** @hime5 hime5.test.compare-concepts.ignores-same-source-pairs */
const ignoresSameSourcePairs = Effect.sync(() => {
  const report = makeReport("single", [
    makeConcept({
      conceptId: "single.a",
      name: "A",
      kind: "const",
      file: "src/a.ts",
      values: ["x", "y"],
    }),
    makeConcept({
      conceptId: "single.b",
      name: "B",
      kind: "const",
      file: "src/b.ts",
      values: ["x", "y"],
    }),
  ]);
  const comparison = compareConceptReports([{ source: "single.json", report }]);

  expect(comparison.duplicateConceptIds).toStrictEqual([]);
  expect(comparison.matchingValues).toStrictEqual([]);
  expect(comparison.matchingShapes).toStrictEqual([]);
});

layer(fixtureLayer)("compareConceptFiles", (it) => {
  it.effect(
    "detects duplicate conceptIds, matching/overlapping values and shapes, and round-trips JSON",
    () => detectsDuplicatesAndOverlaps,
  );

  it.effect("rejects invalid JSON via Effect Schema decoding", () => rejectsInvalidReportJson);

  it.effect("does not pair concepts from the same source report", () => ignoresSameSourcePairs);
});
