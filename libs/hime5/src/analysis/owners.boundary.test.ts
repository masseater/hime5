import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import type { Problem } from "#/types.ts";

import { readRepository } from "./reading.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 hime5.test.owners.default-files */
const defaultFiles = Effect.gen(function* defaultFiles() {
  const packageJson = yield* stringifyUnknown({ name: "fixture" });
  const tsconfig = yield* stringifyUnknown({
    compilerOptions: {
      strict: true,
      module: "nodenext",
      moduleResolution: "nodenext",
      target: "esnext",
      noEmit: true,
      skipLibCheck: true,
    },
    include: ["src"],
  });
  return { "package.json": packageJson, "tsconfig.json": tsconfig };
});

/** @hime5 hime5.test.owners.generic-type-message */
const GENERIC_TYPE_MESSAGE =
  "@hime5 does not go on a generic type, because it is a template and not a concept. Remove the tag.";

/** @hime5 hime5.test.owners.misplaced-tag-message */
const MISPLACED_TAG_MESSAGE =
  "@hime5 registers a concept only on a module-scope const or a module-scope type that no value derives.";

const fixtureRepository = Effect.fn(function* fixtureRepository(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const defaults = yield* defaultFiles;
  const root = yield* directoryWith({ ...defaults, ...files });
  yield* fixtures.symlink(
    repositoryFiles.resolve(import.meta.dirname, "..", "..", "node_modules", "effect"),
    repositoryFiles.join(root, "node_modules", "effect"),
  );
  return root;
});

const findingsWhere = Effect.fn(function* findingsWhere(
  files: Readonly<Record<string, string>>,
  kept: (problem: Problem) => boolean,
) {
  const fixtures = yield* FixtureFiles;
  const root = yield* fixtureRepository(files);
  yield* fixtures.commitAll(root);
  const { problems } = yield* readRepository(root);
  return pipe(
    problems,
    Arr.filter(kept),
    Arr.map((problem) => `${problem.file}:${String(problem.line)} ${problem.rule}`),
  );
});

const isConceptTag = (problem: Problem): boolean => problem.rule === "concept-tag";

const findingsIn = (files: Readonly<Record<string, string>>): ReturnType<typeof findingsWhere> =>
  findingsWhere(files, (problem) => !isConceptTag(problem));

const conceptTagFindingsIn = (
  files: Readonly<Record<string, string>>,
): ReturnType<typeof findingsWhere> => findingsWhere(files, isConceptTag);

const allFindingsIn = (files: Readonly<Record<string, string>>): ReturnType<typeof findingsWhere> =>
  findingsWhere(files, () => true);

/** @hime5 hime5.test.owners.with-effect */
const withEffect = stringifyUnknown({
  name: "fixture",
  dependencies: { effect: "4.0.0" },
});

/** @hime5 hime5.test.owners.status-owner */
const STATUS_OWNER = pipe(
  [
    "/** @hime5 order.status */",
    'export const ORDER_STATUSES = ["draft", "published", "archived"] as const;',
    "export type OrderStatus = (typeof ORDER_STATUSES)[number];",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.owners.leaves-owned-literals-in-tests-alone */
const leavesOwnedLiteralsInTestsAlone = Effect.gen(function* leavesOwnedLiteralsInTestsAlone() {
  const findings = yield* findingsIn({
    "src/status.ts": STATUS_OWNER,
    "src/status.test.ts": pipe(
      [
        'import type { OrderStatus } from "./status.ts";',
        "export const set = (status: OrderStatus): OrderStatus => status;",
        'set("draft");',
        "",
      ],
      Arr.join("\n"),
    ),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 hime5.test.owners.reports-sets-that-restate-extend-or-spell-out-an-owner */
const reportsSetsThatRestateExtendOrSpellOutAn = Effect.gen(
  function* reportsSetsThatRestateExtendOrSpellOutAn() {
    const findings = yield* findingsIn({
      "src/status.ts": STATUS_OWNER,
      "src/use.ts": pipe(
        [
          'import type { OrderStatus } from "./status.ts";',
          'export type Local = "draft" | "published";',
          'export type Wider = OrderStatus | "deleted";',
          "export const set = (status: OrderStatus): OrderStatus => status;",
          'set("draft");',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/use.ts:2 owner-value-set",
      "src/use.ts:3 owner-extension",
      "src/use.ts:5 owned-literal",
    ]);
  },
);

/** @hime5 hime5.test.owners.accepts-sets-derived-from-the-owner */
const acceptsSetsDerivedFromTheOwner = Effect.gen(function* acceptsSetsDerivedFromTheOwner() {
  const findings = yield* findingsIn({
    "src/status.ts": STATUS_OWNER,
    "src/use.ts": pipe(
      [
        'import { ORDER_STATUSES, type OrderStatus } from "./status.ts";',
        'export type Published = Exclude<OrderStatus, "draft">;',
        'export type Early = Extract<OrderStatus, "draft" | "published">;',
        "export const copy = [...ORDER_STATUSES] as const;",
        `export type Phase = OrderStatus | \`\${OrderStatus}:done\`;`,
        "",
      ],
      Arr.join("\n"),
    ),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 hime5.test.owners.reports-annotations-that-cannot-register-an-owner */
const reportsAnnotationsThatCannotRegisterAnOw = Effect.gen(
  function* reportsAnnotationsThatCannotRegisterAnOw() {
    const findings = yield* findingsIn({
      "src/owners.ts": pipe(
        [
          "/** @hime5 */",
          'export const NAMELESS = ["a", "b"] as const;',
          "/** @hime5 letters */",
          "export const COUNT = 1;",
          "/** @hime5 letters */",
          'export type Letter = "a" | "b";',
          "/** @hime5 colors */",
          'export const COLORS = ["red", "blue"] as const;',
          "/** @hime5 colors */",
          'export const HUES = ["green", "cyan"] as const;',
          "/** @hime5 tones */",
          'export const TONES = ["red", "blue"] as const;',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/owners.ts:2 owner-annotation",
      "src/owners.ts:2 duplicate-value-set",
      "src/owners.ts:6 owner-annotation",
      "src/owners.ts:6 duplicate-value-set",
      "src/owners.ts:8 owner-value-set",
      "src/owners.ts:10 owner-annotation",
      "src/owners.ts:12 owner-value-set",
    ]);
  },
);

/** @hime5 hime5.test.owners.says-that-a-generic-type-takes-no-tag */
const saysThatAGenericTypeTakesNoTag = Effect.gen(function* saysThatAGenericTypeTakesNoTag() {
  const fixtures = yield* FixtureFiles;
  const root = yield* fixtureRepository({
    "src/job.ts": pipe(
      [
        "/** @hime5 app.job */",
        "export interface Job<Asked> {",
        "  readonly asked: Asked;",
        "}",
        "/** @hime5 app.pair */",
        "export type Pair<Item> = readonly [Item, Item];",
        "/** @hime5 app.run */",
        "export function run(): void {}",
        "",
      ],
      Arr.join("\n"),
    ),
  });
  yield* fixtures.commitAll(root);
  const { problems } = yield* readRepository(root);

  expect(
    pipe(
      problems,
      Arr.map(({ line, message }) => `${String(line)} ${message}`),
    ),
  ).toStrictEqual([
    `2 ${GENERIC_TYPE_MESSAGE}`,
    `6 ${GENERIC_TYPE_MESSAGE}`,
    `8 ${MISPLACED_TAG_MESSAGE}`,
  ]);
});

/** @hime5 hime5.test.owners.requires-a-concept-on-every-module-value */
const requiresAConceptOnEveryModuleValue = Effect.gen(
  function* requiresAConceptOnEveryModuleValue() {
    const findings = yield* conceptTagFindingsIn({
      "src/values.ts": pipe(
        [
          "/** @hime5 greeting */",
          'export const GREETING = "hello";',
          "/** @hime5 retry.limit How many times a request is retried. */",
          "export const RETRIES = 3;",
          "/** @hime5 layout.defaults */",
          "export const LAYOUT = { columns: 2, gap: 8 };",
          'export const FAREWELL = "bye";',
          "const LIMITS = { low: 1, high: 9 };",
          "export const double = (value: number): number => value * 2;",
          "export function triple(value: number): number {",
          "  const tripled = value * 3;",
          "  return tripled;",
          "}",
          "export class Box {}",
          "export const Boxed = class {};",
          "export const limits = LIMITS;",
          "declare const AMBIENT: string;",
          "export const ambient = AMBIENT;",
          "/**",
          " * @hime5 page.size How many rows a page holds.",
          " */",
          "export const PAGE_SIZE = 20;",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/values.ts:4 concept-tag",
      "src/values.ts:7 concept-tag",
      "src/values.ts:8 concept-tag",
      "src/values.ts:16 concept-tag",
      "src/values.ts:18 concept-tag",
      "src/values.ts:22 concept-tag",
    ]);
  },
);

/** @hime5 hime5.test.owners.judges-duplicates-by-concept-alone */
const judgesDuplicatesByConceptAlone = Effect.gen(function* judgesDuplicatesByConceptAlone() {
  const findings = yield* findingsIn({
    "src/a.ts": pipe(
      [
        "/** @hime5 theme.modes */",
        'export const MODES = ["light", "dark"] as const;',
        "/**",
        " * @hime5 print.modes",
        " * @hime5-distinct Print paper modes are independent of UI theme modes",
        " */",
        'export const PRINT_MODES = ["light", "dark"] as const;',
        "/** @hime5 theme.modes */",
        'export const DEFAULT_MODE = "light";',
        "",
      ],
      Arr.join("\n"),
    ),
  });

  expect(findings).toStrictEqual(["src/a.ts:9 owner-annotation"]);
});

/** @hime5 hime5.test.owners.reports-the-same-unregistered-set-declared-twice */
const reportsTheSameUnregisteredSetDeclaredTwi = Effect.gen(
  function* reportsTheSameUnregisteredSetDeclaredTwi() {
    const findings = yield* findingsIn({
      "src/a.ts": 'export type Mode = "light" | "dark";\n',
      "src/b.ts": 'export const MODES = ["dark", "light"] as const;\n',
    });

    expect(findings).toStrictEqual([
      "src/a.ts:1 duplicate-value-set",
      "src/b.ts:1 duplicate-value-set",
    ]);
  },
);

/** @hime5 hime5.test.owners.accepts-arrays-built-from-named-values */
const acceptsArraysBuiltFromNamedValues = Effect.gen(function* acceptsArraysBuiltFromNamedValues() {
  const findings = yield* findingsIn({
    "src/flags.ts": "export const FLAGS = { read: 1, write: 2 } as const;\n",
    "src/a.ts":
      'import { FLAGS } from "./flags.ts";\nexport const a = [FLAGS.read, FLAGS.write];\n',
    "src/b.ts":
      'import { FLAGS } from "./flags.ts";\nexport const b = [FLAGS.write, FLAGS.read];\n',
    "src/c.ts": pipe(
      [
        'import { FLAGS } from "./flags.ts";',
        "type Flag = (typeof FLAGS)[keyof typeof FLAGS];",
        "const READ: ReadonlySet<Flag> = new Set([FLAGS.read]);",
        "const WRITE: ReadonlySet<Flag> = new Set([FLAGS.write]);",
        "export const both = new Set([...READ, ...WRITE]);",
        "export const listed = [...both];",
        "",
      ],
      Arr.join("\n"),
    ),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 hime5.test.owners.ignores-files-marked-as-generated */
const ignoresFilesMarkedAsGenerated = Effect.gen(function* ignoresFilesMarkedAsGenerated() {
  const findings = yield* findingsIn({
    ".gitattributes": "*.gen.ts linguist-generated\n",
    "src/routes.gen.ts": 'export type Paths = "/" | "/feed";\nexport type To = "/" | "/feed";\n',
    "src/a.ts": 'export type Mode = "light" | "dark";\n',
    "src/b.ts": 'export const MODES = ["dark", "light"] as const;\n',
  });

  expect(findings).toStrictEqual([
    "src/a.ts:1 duplicate-value-set",
    "src/b.ts:1 duplicate-value-set",
  ]);
});

/** @hime5 hime5.test.owners.package-tsconfig */
const PACKAGE_TSCONFIG =
  '{"compilerOptions":{"strict":true,"module":"nodenext","moduleResolution":"nodenext","noEmit":true,"skipLibCheck":true},"include":["src"]}';

/** @hime5 hime5.test.owners.reports-duplicates-across-unrelated-packages */
const reportsDuplicatesAcrossUnrelatedPackages = Effect.gen(
  function* reportsDuplicatesAcrossUnrelatedPackages() {
    const findings = yield* findingsIn({
      "one/package.json": '{"name":"one","dependencies":{"shared":"workspace:*"}}',
      "one/tsconfig.json": PACKAGE_TSCONFIG,
      "one/src/a.ts": 'export type Mode = "light" | "dark";\n',
      "shared/package.json": '{"name":"shared"}',
      "shared/tsconfig.json": PACKAGE_TSCONFIG,
      "shared/src/b.ts": 'export const MODES = ["dark", "light"] as const;\n',
      "two/package.json": '{"name":"two"}',
      "two/tsconfig.json": PACKAGE_TSCONFIG,
      "two/src/c.ts": 'export type Theme = "dark" | "light";\n',
    });

    expect(findings).toStrictEqual([
      "one/src/a.ts:1 duplicate-value-set",
      "shared/src/b.ts:1 duplicate-value-set",
      "two/src/c.ts:1 duplicate-value-set",
    ]);
  },
);

/** @hime5 hime5.test.owners.lets-tagged-numeric-sets-coincide */
const letsTaggedNumericSetsCoincide = Effect.gen(function* letsTaggedNumericSetsCoincide() {
  const findings = yield* findingsIn({
    "one/package.json": '{"name":"one"}',
    "one/tsconfig.json": PACKAGE_TSCONFIG,
    "one/src/a.ts": pipe(
      [
        "/** @hime5 one.a.rank */",
        "export type Rank = 0 | 1 | 2;",
        "export type Level = 3 | 4 | 5;",
        "",
      ],
      Arr.join("\n"),
    ),
    "two/package.json": '{"name":"two"}',
    "two/tsconfig.json": PACKAGE_TSCONFIG,
    "two/src/b.ts": pipe(
      [
        "/** @hime5 two.b.state */",
        "export type State = 2 | 1 | 0;",
        "export type Depth = 5 | 4 | 3;",
        "",
      ],
      Arr.join("\n"),
    ),
  });

  expect(findings).toStrictEqual([
    "one/src/a.ts:3 duplicate-value-set",
    "two/src/b.ts:3 duplicate-value-set",
  ]);
});

/** @hime5 hime5.test.owners.leaves-selected-keys-out */
const leavesSelectedKeysOut = Effect.gen(function* leavesSelectedKeysOut() {
  const findings = yield* findingsIn({
    "one/package.json": '{"name":"one"}',
    "one/tsconfig.json": PACKAGE_TSCONFIG,
    "one/src/a.ts": pipe(
      [
        "/** @hime5 one.a.lit-by-distance */",
        "export const LIT = { far: 0.2, near: 0.8 } as const;",
        'export type Tone = (typeof LIT)["far" | "near"];',
        "",
      ],
      Arr.join("\n"),
    ),
    "two/package.json": '{"name":"two"}',
    "two/tsconfig.json": PACKAGE_TSCONFIG,
    "two/src/b.ts": 'export type Ring = "near" | "far";\n',
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 hime5.test.owners.lets-an-owner-widen-another */
const letsAnOwnerWidenAnother = Effect.gen(function* letsAnOwnerWidenAnother() {
  const findings = yield* findingsIn({
    "base/package.json": '{"name":"base"}',
    "base/tsconfig.json": PACKAGE_TSCONFIG,
    "base/src/platform.ts": pipe(
      [
        "/** @hime5 base.platform.platform-by-name */",
        'export const PLATFORM = { nico: "nico", youtube: "youtube" } as const;',
        "",
      ],
      Arr.join("\n"),
    ),
    "app/package.json": '{"name":"app"}',
    "app/tsconfig.json": PACKAGE_TSCONFIG,
    "app/src/sort.ts": pipe(
      [
        'import { PLATFORM } from "../../base/src/platform.js";',
        "/** @hime5 app.sort.sort-by-name */",
        'export const SORT = { ...PLATFORM, nicoLead: "nico-lead" } as const;',
        "",
      ],
      Arr.join("\n"),
    ),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 hime5.test.owners.leaves-test-constants-out-of-owners */
const leavesTestConstantsOutOfOwners = Effect.gen(function* leavesTestConstantsOutOfOwners() {
  const findings = yield* findingsIn({
    "src/statuses.test.ts": pipe(
      [
        "/** @hime5 order.test.statuses */",
        'export const STATUSES = ["draft", "published", "archived"] as const;',
        "",
      ],
      Arr.join("\n"),
    ),
    "src/use.ts": 'export type Status = "draft" | "published" | "archived";\n',
  });

  expect(findings).toStrictEqual([
    "src/statuses.test.ts:2 duplicate-value-set",
    "src/use.ts:1 duplicate-value-set",
  ]);
});

layer(fixtureLayer)("repository owners", (it) => {
  it.effect(
    "reports sets that restate, extend or spell out an owner's values",
    () => reportsSetsThatRestateExtendOrSpellOutAn,
  );

  it.effect("accepts sets derived from the owner", () => acceptsSetsDerivedFromTheOwner);

  it.effect(
    "reports annotations that cannot register an owner",
    () => reportsAnnotationsThatCannotRegisterAnOw,
  );

  it.effect("says that a generic type takes no tag", () => saysThatAGenericTypeTakesNoTag);

  it.effect(
    "requires a concept on every module-scope constant that holds a value",
    () => requiresAConceptOnEveryModuleValue,
  );

  it.effect("accepts arrays built from named values", () => acceptsArraysBuiltFromNamedValues);

  it.effect("ignores files marked as generated", () => ignoresFilesMarkedAsGenerated);

  it.effect("leaves keys that a type selects out of the value sets", () => leavesSelectedKeysOut);

  it.effect(
    "lets an owner that widens another keep the values it takes from it",
    () => letsAnOwnerWidenAnother,
  );
});

layer(fixtureLayer)("duplicate sets", (it) => {
  it.effect(
    "judges duplicates by concept id and lets two concepts share values",
    () => judgesDuplicatesByConceptAlone,
  );

  it.effect(
    "reports the same unregistered set declared twice",
    () => reportsTheSameUnregisteredSetDeclaredTwi,
  );

  it.effect(
    "reports duplicates between packages that do not depend on each other",
    () => reportsDuplicatesAcrossUnrelatedPackages,
  );

  it.effect(
    "lets numeric sets of two different concepts hold the same values",
    () => letsTaggedNumericSetsCoincide,
  );
});

layer(fixtureLayer)("test files", (it) => {
  it.effect(
    "leaves constants in test files out of the owners",
    () => leavesTestConstantsOutOfOwners,
  );

  it.effect("leaves owned literals in test files alone", () => leavesOwnedLiteralsInTestsAlone);
});

/** @hime5 hime5.test.augmented-shapes.accepts-augmented-shapes */
const acceptsShapesOtherPackagesAugmentInto = Effect.gen(
  function* acceptsShapesOtherPackagesAugmentInto() {
    const sorterManifest = yield* stringifyUnknown({ name: "sorter", types: "./index.d.ts" });
    const sectionsManifest = yield* stringifyUnknown({ name: "sections", types: "./index.d.ts" });
    const packageJson = yield* stringifyUnknown({
      name: "fixture",
      dependencies: { sorter: "1.0.0" },
    });
    const findings = yield* findingsIn({
      "node_modules/sorter/package.json": sorterManifest,
      "node_modules/sorter/index.d.ts": "export interface Page { limit: number; offset: number }\n",
      "node_modules/sections/package.json": sectionsManifest,
      "node_modules/sections/index.d.ts": pipe(
        [
          "export interface Sections { alpha?: string; beta?: number; gamma?: boolean }",
          'declare module "sorter" {',
          "  interface Page extends Sections {}",
          "}",
          "",
        ],
        Arr.join("\n"),
      ),
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import type { Page } from "sorter";',
          'import type {} from "sections";',
          "export interface Sections { alpha?: string; beta?: number; gamma?: boolean }",
          "export type Paged = Page;",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([]);
  },
);

layer(fixtureLayer)("augmented library types", (it) => {
  it.effect(
    "accepts shapes that another package augments into a library type",
    () => acceptsShapesOtherPackagesAugmentInto,
  );
});

/** @hime5 hime5.test.concept-tags.multi-tag-blocks */
const checksMultiTagSingleBlockAndRejectsSplit = Effect.gen(
  function* checksMultiTagSingleBlockAndRejectsSplit() {
    const findings = yield* conceptTagFindingsIn({
      "src/tags.ts": pipe(
        [
          "/**",
          " * @hime5 page.limit",
          " * @internal",
          " * @stability experimental",
          " */",
          "export const PAGE_LIMIT = 50;",
          "/** @internal */",
          "/** @hime5 page.split */",
          "export const SPLIT_AFTER = 10;",
          "/** @hime5 page.split-before */",
          "/** @internal */",
          "export const SPLIT_BEFORE = 20;",
          "/**",
          " * @hime5 page.multiline-desc",
          " * Extra description line.",
          " */",
          "export const MULTILINE_DESC = 30;",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/tags.ts:9 concept-tag",
      "src/tags.ts:12 concept-tag",
      "src/tags.ts:17 concept-tag",
    ]);
  },
);

/** @hime5 hime5.test.concept-tags.effect-v4-dummy-construct */
const requiresTagsOnEffectV4SchemasAndServices = Effect.gen(
  function* requiresTagsOnEffectV4SchemasAndServices() {
    const packageJson = yield* withEffect;
    const findings = yield* conceptTagFindingsIn({
      "package.json": packageJson,
      "src/effect.ts": pipe(
        [
          'import { Context, Effect, Schema } from "effect";',
          'import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";',
          'import { Rpc, RpcGroup } from "effect/unstable/rpc";',
          'import { Toolkit } from "effect/unstable/ai";',
          'import { Workflow } from "effect/unstable/workflow";',
          'export const UntaggedLiterals = Schema.Literals(["a", "b"]);',
          "export const UntaggedStruct = Schema.Struct({ a: Schema.String });",
          'export const UntaggedEnum = Schema.Enum({ a: "a", b: "b" } as const);',
          'export const UntaggedSvc = Context.Service<"Svc", { readonly run: () => void }>("Svc");',
          'export const UntaggedEp = HttpApiEndpoint.get("ep", "/ep");',
          'export const UntaggedGrp = HttpApiGroup.make("grp").add(UntaggedEp);',
          'export const UntaggedApi = HttpApi.make("api").add(UntaggedGrp);',
          'export const UntaggedRpc = Rpc.make("my", { success: Schema.String });',
          "export const UntaggedRpcGrp = RpcGroup.make(UntaggedRpc);",
          "export const UntaggedTk = Toolkit.empty;",
          'export const UntaggedWf = Workflow.make({ name: "wf", payload: { a: Schema.String }, idempotencyKey: ({ a }) => a });',
          'export class RealClass extends Schema.Class<RealClass>("RealClass")({ a: Schema.String }) {}',
          'export class RealError extends Schema.TaggedErrorClass<RealError>("RealError")("RealError", { a: Schema.String }) {}',
          'export const RealFn = Effect.fn("RealFn")(function* (x: number) { return x; });',
          "declare const AMBIENT_SCHEMA: typeof UntaggedLiterals;",
          "export const used = () => AMBIENT_SCHEMA;",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/effect.ts:6 concept-tag",
      "src/effect.ts:7 concept-tag",
      "src/effect.ts:8 concept-tag",
      "src/effect.ts:9 concept-tag",
      "src/effect.ts:10 concept-tag",
      "src/effect.ts:11 concept-tag",
      "src/effect.ts:12 concept-tag",
      "src/effect.ts:13 concept-tag",
      "src/effect.ts:14 concept-tag",
      "src/effect.ts:15 concept-tag",
      "src/effect.ts:16 concept-tag",
    ]);
  },
);

/** @hime5 hime5.test.concept-tags.derived-and-contracted */
const exemptsDerivedTypesAndContractedConsts = Effect.gen(
  function* exemptsDerivedTypesAndContractedConsts() {
    const tagFindings = yield* conceptTagFindingsIn({
      "src/derived.ts": pipe(
        [
          "/** @hime5 order.status */",
          'export const ORDER_STATUSES = ["draft", "published", "archived"] as const;',
          "export type OrderStatus = (typeof ORDER_STATUSES)[number];",
          'export type Published = Exclude<OrderStatus, "draft">;',
          'export type Early = Extract<OrderStatus, "draft" | "published">;',
          "/** @hime5 order.record */",
          "export interface OrderRecord {",
          "  readonly id: string;",
          "  readonly status: OrderStatus;",
          "  readonly count: number;",
          "}",
          'export type Summary = Pick<OrderRecord, "id" | "status">;',
          'export type WithoutCount = Omit<OrderRecord, "count">;',
          'export type RecordId = OrderRecord["id"];',
          "export interface SameRecord extends OrderRecord {}",
          "/** @hime5 order.bad-pick */",
          'export type BadPick = Pick<OrderRecord, "id">;',
          'export const DEFAULT_ORDER: OrderRecord = { id: "1", status: ORDER_STATUSES[0], count: 0 };',
          'export const SATISFIED_ORDER = { id: "2", status: ORDER_STATUSES[1], count: 1 } satisfies OrderRecord;',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(tagFindings).toStrictEqual(["src/derived.ts:17 concept-tag"]);

    const valueFindings = yield* findingsIn({
      "src/contracted.ts": pipe(
        [
          "/** @hime5 order.status */",
          'export const ORDER_STATUSES = ["draft", "published"] as const;',
          "export type OrderStatus = (typeof ORDER_STATUSES)[number];",
          "/** @hime5 order.subset */",
          "export const SUBSET: readonly OrderStatus[] = [ORDER_STATUSES[0], ORDER_STATUSES[1]];",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(valueFindings).toStrictEqual([]);
  },
);

layer(fixtureLayer)("concept tags and Effect v4 targets", (it) => {
  it.effect(
    "accepts multi-tag single JSDoc blocks and rejects split blocks or descriptions",
    () => checksMultiTagSingleBlockAndRejectsSplit,
  );

  it.effect(
    "requires @hime5 on Effect v4 Schema/Service/HttpApi/Rpc/Toolkit/Workflow consts but not classes or functions",
    () => requiresTagsOnEffectV4SchemasAndServices,
  );

  it.effect(
    "exempts derived types and contracted data consts from requiring @hime5",
    () => exemptsDerivedTypesAndContractedConsts,
  );
});

/** @hime5 hime5.test.effect-schema.reads-literal-sets */
const readsLiteralSetsFromSchemaLiteralsAndUni = Effect.gen(
  function* readsLiteralSetsFromSchemaLiteralsAndUni() {
    const packageJson = yield* withEffect;
    const findings = yield* findingsIn({
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import { Schema } from "effect";',
          "/** @hime5 order.status */",
          'export const OrderStatus = Schema.Literals(["draft", "published"]);',
          'export const Restated = Schema.Literals(["draft", "published"]);',
          'export const Unioned = Schema.Union([Schema.Literal("a"), Schema.Literal("b")]);',
          'export const Listed = Schema.Literals(["b", "a"]);',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/a.ts:4 owner-value-set",
      "src/a.ts:5 duplicate-value-set",
      "src/a.ts:6 duplicate-value-set",
    ]);
  },
);

/** @hime5 hime5.test.effect-schema.accepts-owner-derived */
const acceptsSchemasBuiltFromTheOwner = Effect.gen(function* acceptsSchemasBuiltFromTheOwner() {
  const packageJson = yield* withEffect;
  const findings = yield* findingsIn({
    "package.json": packageJson,
    "src/a.ts": pipe(
      [
        'import { Schema } from "effect";',
        "/** @hime5 order.status */",
        'export const OrderStatus = Schema.Literals(["draft", "published"]);',
        "export const Spread = Schema.Literals([...OrderStatus.literals]);",
        'export const Titled = OrderStatus.annotate({ title: "status" });',
        "export const Order = Schema.Struct({ id: Schema.String, status: OrderStatus });",
        "",
      ],
      Arr.join("\n"),
    ),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 hime5.test.effect-schema.accepts-object-and-enum-owners */
const acceptsSchemasDerivedFromObjectAndEnumOwners = Effect.gen(
  function* acceptsSchemasDerivedFromObjectAndEnumOwners() {
    const packageJson = yield* withEffect;
    const findings = yield* findingsIn({
      "package.json": packageJson,
      "src/a.ts": pipe(
        [
          'import { Schema } from "effect";',
          "/** @hime5 order.status-map */",
          'export const OWNER = { draft: "draft", published: "published" } as const;',
          "export const FromObject = Schema.Literals([OWNER.draft, OWNER.published]);",
          "export const ArrayFromObject = [OWNER.draft, OWNER.published] as const;",
          'export const Extended = Schema.Literals([OWNER.draft, OWNER.published, "archived"]);',
          "/** @hime5 order.phase */",
          'export const Phase = Schema.Enum({ init: "init", done: "done" } as const);',
          "export const FromEnum = Schema.Literals([Phase.enums.init, Phase.enums.done]);",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual(["src/a.ts:6 owner-extension"]);
  },
);

layer(fixtureLayer)("Effect Schema", (it) => {
  it.effect(
    "reads literal sets from Schema.Literals and unions of Schema.Literal",
    () => readsLiteralSetsFromSchemaLiteralsAndUni,
  );

  it.effect("accepts schemas built from the owner", () => acceptsSchemasBuiltFromTheOwner);

  it.effect(
    "accepts Schema.Literals derived from object and Schema.Enum owners",
    () => acceptsSchemasDerivedFromObjectAndEnumOwners,
  );
});

/** @hime5 hime5.test.owned-literals.status-owner */
const OBJECT_STATUS_OWNER = pipe(
  [
    "/** @hime5 order.status */",
    'export const ORDER_STATUS = { draft: "draft", published: "published", archived: "archived" } as const;',
    "export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.owned-literals.detects-expanded-positions */
const detectsOwnedLiteralsInComparisonsSwitchSatisfiesAndReturns = Effect.gen(
  function* detectsOwnedLiteralsInComparisonsSwitchSatisfiesAndReturns() {
    const findings = yield* findingsIn({
      "src/status.ts": OBJECT_STATUS_OWNER,
      "src/use.ts": pipe(
        [
          'import type { OrderStatus } from "./status.ts";',
          'export const eqRight = (status: OrderStatus): boolean => status === "draft";',
          'export const neqLeft = (status: OrderStatus): boolean => "archived" !== status;',
          'export const looseEq = (status: OrderStatus): boolean => status == "published";',
          'export const looseNeq = (status: OrderStatus): boolean => "draft" != status;',
          "export function label(status: OrderStatus): string {",
          "  switch (status) {",
          '    case "draft":',
          '      return "D";',
          '    case "published":',
          '      return "P";',
          "    default:",
          '      return "A";',
          "  }",
          "}",
          'export const directSatisfies = "draft" satisfies OrderStatus;',
          'export const nestedSatisfies = { status: "published" } satisfies { readonly status: OrderStatus };',
          "export function explicitReturn(): OrderStatus {",
          '  return "draft";',
          "}",
          'export const arrowReturn = (): OrderStatus => "published";',
          'export const implicitReturn = () => "draft";',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/use.ts:2 owned-literal",
      "src/use.ts:3 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:16 owned-literal",
      "src/use.ts:17 owned-literal",
      "src/use.ts:19 owned-literal",
      "src/use.ts:21 owned-literal",
    ]);
  },
);

/** @hime5 hime5.test.owned-literals.accepts-schema-enum-bindings */
const acceptsSchemaEnumOwnerBindingsEverywhere = Effect.gen(
  function* acceptsSchemaEnumOwnerBindingsEverywhere() {
    const packageJson = yield* withEffect;
    const findings = yield* findingsIn({
      "package.json": packageJson,
      "src/status.ts": pipe(
        [
          'import { Schema } from "effect";',
          "/** @hime5 order.status */",
          'export const OrderStatus = Schema.Enum({ draft: "draft", published: "published" } as const);',
          "export type OrderStatus = typeof OrderStatus.Type;",
          "",
        ],
        Arr.join("\n"),
      ),
      "src/use.ts": pipe(
        [
          'import { OrderStatus } from "./status.ts";',
          "export const isDraft = (status: OrderStatus): boolean => status === OrderStatus.enums.draft;",
          "export const isNotPublished = (status: OrderStatus): boolean => OrderStatus.enums.published !== status;",
          "export function describe(status: OrderStatus): OrderStatus {",
          "  switch (status) {",
          "    case OrderStatus.enums.draft:",
          "      return OrderStatus.enums.draft;",
          "    default:",
          "      return OrderStatus.enums.published;",
          "  }",
          "}",
          "export const checked = OrderStatus.enums.draft satisfies OrderStatus;",
          "export const arrow = (): OrderStatus => OrderStatus.enums.published;",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([]);
  },
);

layer(fixtureLayer)("owned-literal expansion", (it) => {
  it.effect(
    "detects raw owner literals in equality comparisons, switch cases, satisfies, and explicit returns",
    () => detectsOwnedLiteralsInComparisonsSwitchSatisfiesAndReturns,
  );

  it.effect(
    "accepts Schema.Enum <Schema>.enums.<name> bindings in all positions",
    () => acceptsSchemaEnumOwnerBindingsEverywhere,
  );
});

/** @hime5 hime5.test.type-concepts.requires-a-concept-on-every-underived-type */
const requiresAConceptOnEveryUnderivedType = Effect.gen(
  function* requiresAConceptOnEveryUnderivedType() {
    const findings = yield* conceptTagFindingsIn({
      "src/types.ts": pipe(
        [
          "/** @hime5 order.status */",
          'export const ORDER_STATUSES = ["draft", "published"] as const;',
          "export type OrderStatus = (typeof ORDER_STATUSES)[number];",
          "/** @hime5 order.status-type */",
          "export type TaggedStatus = (typeof ORDER_STATUSES)[number];",
          "/** @hime5 order.shape */",
          "export interface Order {",
          "  readonly status: OrderStatus;",
          "}",
          "export interface Line {",
          "  readonly count: number;",
          "}",
          'export type Mode = "light" | "dark";',
          "/** @hime5 order.pair */",
          "export type Pair = readonly [Order, Line];",
          "export type Boxed<T> = { readonly value: T };",
          "export const show = (order: Order): string => {",
          "  type Local = { readonly order: Order };",
          "  const local: Local = { order };",
          "  return local.order.status;",
          "};",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/types.ts:5 concept-tag",
      "src/types.ts:10 concept-tag",
      "src/types.ts:13 concept-tag",
    ]);
  },
);

layer(fixtureLayer)("type concepts", (it) => {
  it.effect(
    "requires a concept on every module-scope type that no value derives",
    () => requiresAConceptOnEveryUnderivedType,
  );
});

/** @hime5 hime5.test.value-identity.distinct-fixture */
const DISTINCT_FIXTURE: Readonly<Record<string, string>> = {
  "src/base.ts": pipe(
    ["/** @hime5 ui.theme */", 'export const UI_THEMES = ["light", "dark"] as const;', ""],
    Arr.join("\n"),
  ),
  "src/valid.ts": pipe(
    [
      "/**",
      " * @hime5 print.paper-tone",
      " * @hime5-distinct Paper tone options share names with screen themes only in v1",
      " */",
      'export const PAPER_TONES = ["dark", "light"] as const;',
      "/**",
      " * @hime5 css.media-scheme",
      " * @hime5-distinct CSS prefers-color-scheme media query vocabulary",
      " */",
      'export type CssMediaScheme = "light" | "dark" | "no-preference";',
      "",
    ],
    Arr.join("\n"),
  ),
  "src/invalid.ts": pipe(
    [
      "/**",
      " * @hime5 bad.empty-reason",
      " * @hime5-distinct",
      " */",
      'export const EMPTY_REASON = ["light", "dark"] as const;',
      "/**",
      " * @hime5 bad.no-overlap",
      " * @hime5-distinct Unrelated unique values do not overlap any owner",
      " */",
      'export const NO_OVERLAP = ["unique-one", "unique-two"] as const;',
      "/**",
      " * @hime5 bad.scalar",
      " * @hime5-distinct Scalar is not a finite value set",
      " */",
      "export const SCALAR = 42;",
      "",
    ],
    Arr.join("\n"),
  ),
};

/** @hime5 hime5.test.value-identity.blocks-cross-owner-raw-sets */
const blocksCrossOwnerRawEqualSubsetAndExtendedValueSets = Effect.gen(
  function* blocksCrossOwnerRawEqualSubsetAndExtendedValueSets() {
    const packageJson = yield* withEffect;
    const findings = yield* allFindingsIn({
      "package.json": packageJson,
      "src/canonical.ts": pipe(
        [
          'import { Schema } from "effect";',
          "/** @hime5 ui.theme-modes */",
          'export const THEME_MODES = ["light", "dark", "system"] as const;',
          "/** @hime5 ui.binary-choice */",
          'export const BinaryChoice = Schema.Literals(["yes", "no"]);',
          "/** @hime5 grid.columns */",
          "export const GRID_COLUMNS = [1, 2, 3] as const;",
          "",
        ],
        Arr.join("\n"),
      ),
      "src/duplicates.ts": pipe(
        [
          'import { Schema } from "effect";',
          "/** @hime5 print.reordered-choice */",
          'export const REORDERED_CHOICE = ["no", "yes"] as const;',
          "/** @hime5 form.schema-choice */",
          'export const FormChoice = Schema.Literals(["yes", "no"]);',
          "/** @hime5 css.narrow-modes */",
          'export const NARROW_MODES = ["light", "dark"] as const;',
          "/** @hime5 export.extended-choice */",
          'export const EXTENDED_CHOICE = ["yes", "no", "maybe"] as const;',
          "/** @hime5 retry.backoff-steps */",
          "export const BACKOFF_STEPS = [3, 2, 1] as const;",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/canonical.ts:3 owner-extension",
      "src/canonical.ts:5 owner-value-set",
      "src/duplicates.ts:3 owner-value-set",
      "src/duplicates.ts:5 owner-value-set",
      "src/duplicates.ts:7 owner-value-set",
      "src/duplicates.ts:9 owner-extension",
    ]);
  },
);

/** @hime5 hime5.test.value-identity.owner-derived-constants */
const exemptsOwnerDerivedConstantsAndRejectsUnnecessaryTags = Effect.gen(
  function* exemptsOwnerDerivedConstantsAndRejectsUnnecessaryTags() {
    const packageJson = yield* withEffect;
    const findings = yield* allFindingsIn({
      "package.json": packageJson,
      "src/owner.ts": pipe(
        [
          'import { Schema } from "effect";',
          "/** @hime5 order.status-map */",
          'export const ORDER_STATUS = { draft: "draft", published: "published", archived: "archived" } as const;',
          "export const ORDER_STATUSES = [ORDER_STATUS.draft, ORDER_STATUS.published] as const;",
          "export const OrderStatusSchema = Schema.Literals(ORDER_STATUSES);",
          "export const DirectSubsetSchema = Schema.Literals([ORDER_STATUS.draft, ORDER_STATUS.archived]);",
          "export const AllStatusValues = Object.values(ORDER_STATUS);",
          "/** @hime5 order.unnecessary-derived-tag */",
          "export const TAGGED_DERIVED = [ORDER_STATUS.draft, ORDER_STATUS.published] as const;",
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual(["src/owner.ts:9 concept-tag"]);
  },
);

/** @hime5 hime5.test.value-identity.distinct-tag-allowance */
const enforcesDistinctAllowanceRationaleAndOverlapRequirement = Effect.gen(
  function* enforcesDistinctAllowanceRationaleAndOverlapRequirement() {
    const findings = yield* allFindingsIn(DISTINCT_FIXTURE);

    expect(findings).toStrictEqual([
      "src/invalid.ts:5 owner-annotation",
      "src/invalid.ts:5 owner-value-set",
      "src/invalid.ts:10 owner-annotation",
      "src/invalid.ts:15 owner-annotation",
    ]);
  },
);

/** @hime5 hime5.test.value-identity.call-result-not-owner */
const excludesCallReturnTypesFromOwnersAndFlagsCallArgumentLiterals = Effect.gen(
  function* excludesCallReturnTypesFromOwnersAndFlagsCallArgumentLiterals() {
    const findings = yield* allFindingsIn({
      "src/kinds.ts": pipe(
        [
          "/** @hime5 syntax.file-kind */",
          'export const FILE_KIND = { declaration: "Declaration", script: "Script" } as const;',
          "export type FileKind = (typeof FILE_KIND)[keyof typeof FILE_KIND];",
          'export declare function extensionsOf(kind: FileKind): readonly [".d.ts", ".d.mts"];',
          "",
        ],
        Arr.join("\n"),
      ),
      "src/use.ts": pipe(
        [
          'import { extensionsOf } from "./kinds.ts";',
          "/** @hime5 syntax.declaration-extensions */",
          'export const DECLARATION = extensionsOf("Declaration");',
          "/** @hime5 syntax.raw-extensions */",
          'export const RAW_EXTENSIONS = [".d.ts", ".d.mts"] as const;',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual(["src/use.ts:3 owned-literal"]);
  },
);

/** @hime5 hime5.test.value-identity.untagged-type-extension */
const emitsConceptTagAndOwnerExtensionOnUntaggedExtendingTypes = Effect.gen(
  function* emitsConceptTagAndOwnerExtensionOnUntaggedExtendingTypes() {
    const findings = yield* allFindingsIn({
      "src/owner.ts": pipe(
        [
          "/** @hime5 order.statuses */",
          'export const ORDER_STATUSES = ["draft", "published"] as const;',
          "export type OrderStatus = (typeof ORDER_STATUSES)[number];",
          "",
        ],
        Arr.join("\n"),
      ),
      "src/extend.ts": pipe(
        [
          'import { ORDER_STATUSES, type OrderStatus } from "./owner.ts";',
          'export type WiderAlias = OrderStatus | "deleted";',
          'export type WiderQuery = (typeof ORDER_STATUSES)[number] | "archived";',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([
      "src/extend.ts:2 concept-tag",
      "src/extend.ts:2 owner-extension",
      "src/extend.ts:3 concept-tag",
      "src/extend.ts:3 owner-extension",
    ]);
  },
);

/** @hime5 hime5.test.value-identity.chained-schema-literals */
const doesNotSelfFlagChainedSchemaLiteralsOwners = Effect.gen(
  function* doesNotSelfFlagChainedSchemaLiteralsOwners() {
    const findings = yield* allFindingsIn({
      "src/schema.ts": pipe(
        [
          'import { Schema } from "effect";',
          "/** @hime5 site.kind */",
          'export const SiteSchema = Schema.Literals(["youtube", "file"]).annotate({ identifier: "Site" });',
          "/** @hime5 prompt.source */",
          'export const PromptSource = Schema.Literals(["user", "system"]).pipe(Schema.optionalKey);',
          "",
        ],
        Arr.join("\n"),
      ),
    });

    expect(findings).toStrictEqual([]);
  },
);

layer(fixtureLayer)("value-set identity and allowances", (it) => {
  it.effect(
    "blocks cross-owner raw equal, subset, and extended value sets while allowing numeric coincidences",
    () => blocksCrossOwnerRawEqualSubsetAndExtendedValueSets,
  );

  it.effect(
    "exempts constants derived from owner symbols and rejects @hime5 tags on them",
    () => exemptsOwnerDerivedConstantsAndRejectsUnnecessaryTags,
  );

  it.effect(
    "permits distinct raw value sets only with @hime5-distinct <reason> on overlapping sets",
    () => enforcesDistinctAllowanceRationaleAndOverlapRequirement,
  );

  it.effect(
    "does not register regular call results as value-set owners and detects owned-literal arguments",
    () => excludesCallReturnTypesFromOwnersAndFlagsCallArgumentLiterals,
  );

  it.effect(
    "emits both concept-tag and owner-extension when an untagged type adds values to an owner",
    () => emitsConceptTagAndOwnerExtensionOnUntaggedExtendingTypes,
  );

  it.effect(
    "does not self-flag Schema.Literals owners wrapped in chained .annotate() or .pipe() calls",
    () => doesNotSelfFlagChainedSchemaLiteralsOwners,
  );
});
