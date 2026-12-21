import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { ConceptsReportJson } from "#/concept-report.ts";
import type { ConceptDefinition } from "#/concept-report.ts";

import { encodeConceptsReportJson, formatConceptsReport } from "./format.ts";
import { listConcepts } from "./list.ts";

/** @hime5 hime5.test.list-concepts.encode-json */
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.list-concepts.single-cluster */
const SINGLE_CLUSTER = 1;

/** @hime5 hime5.test.list-concepts.tsconfig */
const TSCONFIG = {
  compilerOptions: {
    strict: true,
    module: "nodenext",
    moduleResolution: "nodenext",
    target: "esnext",
    noEmit: true,
    skipLibCheck: true,
  },
  include: ["src"],
};

/** @hime5 hime5.test.list-concepts.core-statuses-source */
const CORE_STATUSES_SOURCE = pipe(
  [
    "/** @hime5 core.order.statuses */",
    'export const ORDER_STATUSES = ["draft", "published"] as const;',
    "export type OrderStatus = (typeof ORDER_STATUSES)[number];",
    "export const firstStatus = (current: OrderStatus): OrderStatus => ORDER_STATUSES[0];",
    "/** @hime5 core.order.internal-code */",
    'export const INTERNAL_CODE = "secret";',
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.list-concepts.core-consumer-source */
const CORE_CONSUMER_SOURCE = pipe(
  [
    'import { ORDER_STATUSES } from "./statuses.ts";',
    'import type { OrderStatus } from "./statuses.ts";',
    'export type ActiveStatus = Exclude<OrderStatus, "draft">;',
    "export const isDraft = (status: OrderStatus): boolean => status === ORDER_STATUSES[0];",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.list-concepts.app-use-source */
const APP_USE_SOURCE = pipe(
  [
    'import { ORDER_STATUSES } from "../../core/src/index.ts";',
    'import type { OrderStatus } from "../../core/src/index.ts";',
    "export type AppStatus = (typeof ORDER_STATUSES)[number];",
    "export const defaultStatus: OrderStatus = ORDER_STATUSES[0];",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.list-concepts.cluster-a-source */
const CLUSTER_A_SOURCE = pipe(
  [
    'import { Schema } from "effect";',
    "/** @hime5 a.modes */",
    'export const MODES = ["light", "dark"] as const;',
    "/** @hime5 a.record */",
    "export interface RecordA {",
    "  readonly id: string;",
    "  readonly name: string;",
    "  readonly count: number;",
    "}",
    "/** @hime5 a.struct */",
    "export const StructA = Schema.Struct({",
    "  id: Schema.String,",
    "  name: Schema.String,",
    "  count: Schema.Number,",
    "});",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.list-concepts.cluster-b-source */
const CLUSTER_B_SOURCE = pipe(
  [
    'import { Schema } from "effect";',
    "/** @hime5 b.themes */",
    'export const Themes = Schema.Literals(["dark", "light"]);',
    "/** @hime5 b.entry */",
    "export type EntryB = {",
    "  readonly id: string;",
    "  readonly name: string;",
    "  readonly count: number;",
    "  readonly extra: boolean;",
    "};",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.list-concepts.destructuring-source */
const DESTRUCTURING_SOURCE = pipe(
  [
    'import type { SchemaAST } from "effect";',
    "/** @hime5 d.levels */",
    'export const LEVELS = ["low", "high"] as const;',
    "export const levelCount = LEVELS.length;",
    "export const hasAnnotations = (ast: SchemaAST.AST): boolean => {",
    "  const { annotations } = ast;",
    "  return annotations !== undefined;",
    "};",
    "",
  ],
  Arr.join("\n"),
);

const findConcept = (
  concepts: readonly ConceptDefinition[],
  conceptId: string,
): ConceptDefinition => {
  const found = Arr.findFirst(concepts, (concept) => concept.conceptId === conceptId);
  if (Option.isNone(found)) {
    throw new Error(`Expected concept ${conceptId}`);
  }
  return found.value;
};

const fixtureWorkspace = Effect.fn(function* fixtureWorkspace(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* directoryWith(files);
  yield* fixtures.symlink(
    repositoryFiles.resolve(import.meta.dirname, "..", "..", "node_modules", "effect"),
    repositoryFiles.join(root, "node_modules", "effect"),
  );
  yield* fixtures.commitAll(root);
  return root;
});

/** @hime5 hime5.test.list.workspace-report-fixture */
const workspaceReportFixture = Effect.gen(function* workspaceReportFixture() {
  const tsconfig = yield* encodeJson(TSCONFIG);
  const corePkg = yield* encodeJson({
    name: "@fixture/core",
    exports: { ".": "./src/index.ts", "./extra": "./src/extra.ts" },
  });
  const appPkg = yield* encodeJson({
    name: "@fixture/app",
    dependencies: { "@fixture/core": "workspace:*" },
  });
  const root = yield* fixtureWorkspace({
    "packages/core/package.json": corePkg,
    "packages/core/tsconfig.json": tsconfig,
    "packages/core/src/statuses.ts": CORE_STATUSES_SOURCE,
    "packages/core/src/consumer.ts": CORE_CONSUMER_SOURCE,
    "packages/core/src/index.ts":
      'export { ORDER_STATUSES } from "./statuses.ts";\nexport type { OrderStatus } from "./statuses.ts";\n',
    "packages/core/src/extra.ts": 'export { ORDER_STATUSES } from "./statuses.ts";\n',
    "packages/app/package.json": appPkg,
    "packages/app/tsconfig.json": tsconfig,
    "packages/app/src/use.ts": APP_USE_SOURCE,
  });
  return yield* listConcepts(root);
});

const expectStatusesConcept = (statuses: ConceptDefinition): void => {
  expect(statuses.name).toBe("ORDER_STATUSES");
  expect(statuses.kind).toBe("const");
  expect(statuses.values).toStrictEqual(["draft", "published"]);
  expect(statuses.package).toBe("@fixture/core");
  expect(statuses.exportPaths).toStrictEqual([".", "./extra"]);
  expect(statuses.location).toBe(
    `packages/core/src/statuses.ts:${String(statuses.line)}:${String(statuses.column)}`,
  );
  expect(statuses.usage).toStrictEqual({
    derivedSites: { sameFile: 1, samePackage: 1, otherWorkspaces: 1 },
    valueRefs: { sameFile: 1, samePackage: 1, otherWorkspaces: 1 },
    typedSlots: { sameFile: 2, samePackage: 1, otherWorkspaces: 1 },
  });
};

const expectClustersReport = (clusters: {
  readonly equalValues: readonly {
    readonly concepts: readonly { readonly conceptId: string }[];
  }[];
  readonly similarShapes: readonly {
    readonly concepts: readonly { readonly conceptId: string }[];
    readonly sharedProperties: readonly string[];
  }[];
}): void => {
  const equalIds = Arr.head(clusters.equalValues).pipe(
    Option.map((cluster) =>
      pipe(
        cluster.concepts,
        Arr.map((concept) => concept.conceptId),
      ),
    ),
    Option.getOrElse((): readonly string[] => []),
  );
  const shapeCluster = Arr.head(clusters.similarShapes);
  const shapeIds = shapeCluster.pipe(
    Option.map((cluster) =>
      pipe(
        cluster.concepts,
        Arr.map((concept) => concept.conceptId),
      ),
    ),
    Option.getOrElse((): readonly string[] => []),
  );
  const sharedProps = shapeCluster.pipe(
    Option.map((cluster) => cluster.sharedProperties),
    Option.getOrElse((): readonly string[] => []),
  );

  expect(clusters.equalValues).toHaveLength(SINGLE_CLUSTER);
  expect(equalIds).toStrictEqual(["a.modes", "b.themes"]);
  expect(clusters.similarShapes).toHaveLength(SINGLE_CLUSTER);
  expect(shapeIds).toStrictEqual(["a.record", "a.struct", "b.entry"]);
  expect(sharedProps).toStrictEqual(["count: number", "id: string", "name: string"]);
};

/** @hime5 hime5.test.list-concepts.reports-definitions-exports-and-usage */
const reportsDefinitionsExportsAndUsage = Effect.gen(function* reportsDefinitionsExportsAndUsage() {
  const report = yield* workspaceReportFixture;
  const statuses = findConcept(report.concepts, "core.order.statuses");
  const internalCode = findConcept(report.concepts, "core.order.internal-code");
  const json = yield* encodeConceptsReportJson(report);
  const roundTripped = yield* Schema.decodeEffect(ConceptsReportJson)(json);

  expectStatusesConcept(statuses);

  expect(internalCode.exportPaths).toStrictEqual([]);
  expect(internalCode.values).toStrictEqual(["secret"]);
  expect(roundTripped).toStrictEqual(report);
  expect(formatConceptsReport(report)).toContain("exports=[., ./extra]");
});

/** @hime5 hime5.test.list-concepts.builds-value-and-shape-clusters */
const buildsValueAndShapeClusters = Effect.gen(function* buildsValueAndShapeClusters() {
  const tsconfig = yield* encodeJson(TSCONFIG);
  const pkg = yield* encodeJson({ name: "@fixture/clusters" });
  const root = yield* fixtureWorkspace({
    "package.json": pkg,
    "tsconfig.json": tsconfig,
    "src/a.ts": CLUSTER_A_SOURCE,
    "src/b.ts": CLUSTER_B_SOURCE,
  });
  const report = yield* listConcepts(root);

  expectClustersReport(report.clusters);
});

/** @hime5 hime5.test.list-concepts.reads-destructuring-declarations */
const readsDestructuringDeclarations = Effect.gen(function* readsDestructuringDeclarations() {
  const tsconfig = yield* encodeJson(TSCONFIG);
  const pkg = yield* encodeJson({ name: "@fixture/destructuring" });
  const root = yield* fixtureWorkspace({
    "package.json": pkg,
    "tsconfig.json": tsconfig,
    "src/levels.ts": DESTRUCTURING_SOURCE,
  });
  const report = yield* listConcepts(root);
  const levels = findConcept(report.concepts, "d.levels");

  expect(levels.usage.valueRefs).toStrictEqual({
    sameFile: 1,
    samePackage: 0,
    otherWorkspaces: 0,
  });
});

/** @hime5 hime5.test.list-concepts.single-value-source */
const SINGLE_VALUE_SOURCE = pipe(
  [
    "/** @hime5 s.skill-file */",
    'export const SKILL_FILE = "SKILL.md";',
    "/** @hime5 s.skill-document */",
    'export const SKILL_DOCUMENT = "SKILL.md";',
    "/** @hime5 s.suffixes */",
    'export const SUFFIXES: readonly string[] = [".test.ts", ".test.tsx"];',
    "/** @hime5 s.names */",
    'export const NAMES = new Set(["alpha", "beta"]);',
    "/** @hime5 s.agent-documents */",
    'export const AGENT_DOCUMENTS = { skill: "SKILL.md", agents: "AGENTS.md" } as const;',
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.list-concepts.reads-single-and-widened-values */
const readsSingleAndWidenedValues = Effect.gen(function* readsSingleAndWidenedValues() {
  const tsconfig = yield* encodeJson(TSCONFIG);
  const pkg = yield* encodeJson({ name: "@fixture/single" });
  const root = yield* fixtureWorkspace({
    "package.json": pkg,
    "tsconfig.json": tsconfig,
    "src/values.ts": SINGLE_VALUE_SOURCE,
  });
  const report = yield* listConcepts(root);
  const valuesOf = (conceptId: string): readonly (string | number)[] =>
    findConcept(report.concepts, conceptId).values;

  expect(valuesOf("s.skill-file")).toStrictEqual(["SKILL.md"]);
  expect(valuesOf("s.suffixes")).toStrictEqual([".test.ts", ".test.tsx"]);
  expect(valuesOf("s.names")).toStrictEqual(["alpha", "beta"]);
  expect(
    pipe(
      report.clusters.equalValues,
      Arr.map((cluster) =>
        pipe(
          cluster.concepts,
          Arr.map((concept) => concept.conceptId),
        ),
      ),
    ),
  ).toStrictEqual([["s.skill-document", "s.skill-file"]]);
  expect(valuesOf("s.agent-documents")).toStrictEqual(["SKILL.md", "AGENTS.md"]);
});

layer(fixtureLayer)("listConcepts", (it) => {
  it.effect(
    "reads the values of single-literal constants and of collections typed wider than their contents",
    () => readsSingleAndWidenedValues,
  );

  it.effect(
    "reports definitions, exportPaths, usage breakdown by scope, and deterministic JSON",
    () => reportsDefinitionsExportsAndUsage,
  );

  it.effect(
    "clusters concepts with equal value sets and similar property shapes including Schema.Struct",
    () => buildsValueAndShapeClusters,
  );

  it.effect(
    "lists concepts of a file that destructures a parameter typed by a dependency, without comparing nodes structurally",
    () => readsDestructuringDeclarations,
  );
});
