import {
  listConfigFiles,
  mentions,
  openWorkspace,
  withProject,
} from "@r_masseater/repo-kit/project";
import type { Workspace } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, pipe } from "effect";

import { isTestFilePath } from "#/concept-report.ts";
import type { ConceptDefinition, ConceptUsage, ConceptsReport } from "#/concept-report.ts";
import { CONCEPT_TAG } from "#/tool-name.ts";

import { clustersOf } from "./clusters.ts";
import { exportIndexForProject, mergeExportPaths } from "./exports.ts";
import { buildConceptLookup } from "./lookup.ts";
import type { ConceptTarget } from "./lookup.ts";
import { scanConceptsInFile } from "./tags.ts";
import type { ScannedConcept } from "./tags.ts";
import { aggregateUsageHits, collectProjectUsage, ZERO_USAGE } from "./usage.ts";

/** @hime5 hime5.list-concepts.collected-concept */
interface CollectedConcept {
  readonly concept: ScannedConcept;
  readonly package: string | null;
  readonly exportPaths: readonly string[];
}

const conceptOrder = Order.combine(
  Order.mapInput(Order.String, (concept: ConceptDefinition) => concept.conceptId),
  Order.mapInput(Order.String, (concept: ConceptDefinition) => concept.location),
);

const scanConfigConcepts = Effect.fn("scanConfigConcepts")(function* scanConfigConcepts(
  workspace: Workspace,
  configPath: string,
) {
  const files = yield* RepositoryFiles;
  const relative = (file: string): string => files.relative(workspace.root, file);
  return yield* withProject(workspace)(configPath)((project) =>
    Effect.gen(function* scanLoadedProject() {
      const exportIndex = yield* exportIndexForProject(workspace.root, configPath, project);
      const packageName = Option.getOrNull(project.packageName);
      return pipe(
        project.sourceFiles,
        Arr.filter((sourceFile) => !isTestFilePath(sourceFile.fileName)),
        Arr.flatMap((sourceFile) =>
          scanConceptsInFile(project.checker, project.program)(
            sourceFile,
            relative(sourceFile.fileName),
          ),
        ),
        Arr.map((concept): CollectedConcept => {
          const fromPos = exportIndex.byDeclarationKey.get(concept.declarationKey) ?? [];
          const fromSym = exportIndex.bySymbolKey.get(concept.key) ?? [];
          return {
            concept,
            package: packageName,
            exportPaths: mergeExportPaths(fromPos, fromSym),
          };
        }),
      );
    }),
  );
});

const mergeCollected = (items: readonly CollectedConcept[]): readonly CollectedConcept[] => {
  const merged = new Map<string, CollectedConcept>();
  for (const item of items) {
    const next = Option.match(Option.fromUndefinedOr(merged.get(item.concept.key)), {
      onNone: () => item,
      onSome: (existing): CollectedConcept => ({
        concept: existing.concept,
        package: existing.package ?? item.package,
        exportPaths: mergeExportPaths(existing.exportPaths, item.exportPaths),
      }),
    });
    merged.set(item.concept.key, next);
  }
  return [...merged.values()];
};

const toConceptTarget = (item: CollectedConcept): ConceptTarget => ({
  conceptId: item.concept.conceptId,
  key: item.concept.key,
  declarationKey: item.concept.declarationKey,
  file: item.concept.file,
  package: item.package,
});

const toConceptDefinition =
  (usageByConceptId: ReadonlyMap<string, ConceptUsage>) =>
  ({ concept, package: pkg, exportPaths }: CollectedConcept): ConceptDefinition => ({
    conceptId: concept.conceptId,
    name: concept.name,
    kind: concept.kind,
    values: concept.values,
    properties: concept.properties,
    package: pkg,
    exportPaths,
    file: concept.file,
    line: concept.line,
    column: concept.column,
    location: `${concept.file}:${String(concept.line)}:${String(concept.column)}`,
    usage: usageByConceptId.get(concept.conceptId) ?? ZERO_USAGE,
  });

const collectUsageAcrossConfigs = Effect.fn("collectUsageAcrossConfigs")(
  function* collectUsageAcrossConfigs(
    workspace: Workspace,
    configPaths: readonly string[],
    collected: readonly CollectedConcept[],
  ) {
    const files = yield* RepositoryFiles;
    const lookup = buildConceptLookup(pipe(collected, Arr.map(toConceptTarget)));
    const relative = (file: string): string => files.relative(workspace.root, file);
    const usagePerConfig = yield* Effect.forEach(
      configPaths,
      (configPath) =>
        withProject(workspace)(configPath)((project) =>
          Effect.sync(() => collectProjectUsage(project, lookup, relative)),
        ),
      { concurrency: 1 },
    );
    return aggregateUsageHits(Arr.flatten(Arr.getSomes(usagePerConfig)));
  },
);

const scanRepositoryConcepts = Effect.fn("scanRepositoryConcepts")(function* scanRepositoryConcepts(
  workspace: Workspace,
  configPaths: readonly string[],
) {
  const taggedConfigs = yield* pipe(
    configPaths,
    Effect.filter(mentions(`@${CONCEPT_TAG}`)(workspace.compiler)),
  );
  const scanned = yield* Effect.forEach(
    taggedConfigs,
    (configPath) => scanConfigConcepts(workspace, configPath),
    { concurrency: 1 },
  );
  return mergeCollected(Arr.flatten(Arr.getSomes(scanned)));
});

export const scanConceptClusters = Effect.fn("scanConceptClusters")(function* scanConceptClusters(
  workspace: Workspace,
  configPaths: readonly string[],
) {
  const collected = yield* scanRepositoryConcepts(workspace, configPaths);
  const emptyUsage = new Map<string, ConceptUsage>();
  const definitions = pipe(collected, Arr.map(toConceptDefinition(emptyUsage)));
  return clustersOf(Arr.sort(definitions, conceptOrder));
});

export const listConcepts = Effect.fn("listConcepts")(function* listConcepts(root: string) {
  const files = yield* RepositoryFiles;
  const workspace = yield* openWorkspace(root);
  const configPaths = yield* listConfigFiles(root);
  const collected = yield* scanRepositoryConcepts(workspace, configPaths);
  const usageByConceptId = yield* collectUsageAcrossConfigs(workspace, configPaths, collected);
  const definitions = pipe(collected, Arr.map(toConceptDefinition(usageByConceptId)));
  const concepts = Arr.sort(definitions, conceptOrder);
  return {
    repository: files.basename(root),
    concepts,
    clusters: clustersOf(concepts),
  } satisfies ConceptsReport;
}, Effect.scoped);
