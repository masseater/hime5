import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Array as Arr, pipe } from "effect";
import { expect } from "vite-plus/test";

import { conceptTagFindingsIn, findingsIn } from "./findings.test.support.ts";

/** @hime5 hime5.test.owners.status-owner Fixture module that registers the order status set as an owner with a hime5 annotation. */
const STATUS_OWNER = pipe(
  [
    "/** @hime5 order.status */",
    'export const ORDER_STATUSES = ["draft", "published", "archived"] as const;',
    "export type OrderStatus = (typeof ORDER_STATUSES)[number];",
    "",
  ],
  Arr.join("\n"),
);

/** @hime5 hime5.test.owners.leaves-owned-literals-in-tests-alone Checks that a test may spell an owner's value, since the test pins the value it expects. */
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

/** @hime5 hime5.test.owners.reports-sets-that-restate-extend-or-spell-out-an-owner Checks that a local union restating, widening or spelling out an owner's values is reported. */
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

/** @hime5 hime5.test.owners.accepts-sets-derived-from-the-owner Checks that types built with Exclude, Extract, a template over the owner's type or a copy of the owner's array raise nothing. */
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

/** @hime5 hime5.test.owners.reports-annotations-that-cannot-register-an-owner Checks that an annotation without an id, on a non-set value, on a type, or repeating another owner's id is reported. */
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
      "src/owners.ts:10 owner-annotation",
    ]);
  },
);

/** @hime5 hime5.test.owners.requires-a-concept-on-every-module-value Checks that module-scope constants holding plain values need a one-line concept tag with a description while functions, classes and ambient values need none. */
const requiresAConceptOnEveryModuleValue = Effect.gen(
  function* requiresAConceptOnEveryModuleValue() {
    const findings = yield* conceptTagFindingsIn({
      "src/values.ts": pipe(
        [
          "/** @hime5 greeting The first line a page shows. */",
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
      "src/values.ts:6 concept-tag",
      "src/values.ts:7 concept-tag",
      "src/values.ts:8 concept-tag",
      "src/values.ts:16 concept-tag",
      "src/values.ts:18 concept-tag",
      "src/values.ts:22 concept-tag",
    ]);
  },
);

/** @hime5 hime5.test.owners.judges-duplicates-by-concept-alone Checks that two concepts may hold equal values and that only a concept id declared twice is reported. */
const judgesDuplicatesByConceptAlone = Effect.gen(function* judgesDuplicatesByConceptAlone() {
  const findings = yield* findingsIn({
    "src/a.ts": pipe(
      [
        "/** @hime5 theme.modes */",
        'export const MODES = ["light", "dark"] as const;',
        "/** @hime5 print.modes */",
        'export const PRINT_MODES = ["light", "dark"] as const;',
        "/** @hime5 theme.modes */",
        'export const DEFAULT_MODE = "light";',
        "",
      ],
      Arr.join("\n"),
    ),
  });

  expect(findings).toStrictEqual(["src/a.ts:6 owner-annotation"]);
});

/** @hime5 hime5.test.owners.reports-the-same-unregistered-set-declared-twice Checks that a value set written in two files without an owner is reported in both. */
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

/** @hime5 hime5.test.owners.accepts-arrays-built-from-named-values Checks that arrays and sets made from members of a named constant are not taken as duplicate literal sets. */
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

/** @hime5 hime5.test.owners.ignores-files-marked-as-generated Checks that files gitattributes marks as generated are left out of duplicate detection. */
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

/** @hime5 hime5.test.owners.package-tsconfig Compiler settings each fixture package of the multi-package case uses. */
const PACKAGE_TSCONFIG =
  '{"compilerOptions":{"strict":true,"module":"nodenext","moduleResolution":"nodenext","noEmit":true,"skipLibCheck":true},"include":["src"]}';

/** @hime5 hime5.test.owners.reports-duplicates-only-between-dependent-packages Checks that a duplicate set is reported only across packages where one depends on the other. */
const reportsDuplicatesOnlyBetweenPackagesTha = Effect.gen(
  function* reportsDuplicatesOnlyBetweenPackagesTha() {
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
    ]);
  },
);

/** @hime5 hime5.test.owners.leaves-test-constants-out-of-owners Checks that a tagged constant in a test file is not an owner, so production code that spells the same values is told to register its own owner instead of deriving from a test. */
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

  it.effect(
    "requires a concept on every module-scope constant that holds a value",
    () => requiresAConceptOnEveryModuleValue,
  );

  it.effect(
    "judges duplicates by concept id and lets two concepts share values",
    () => judgesDuplicatesByConceptAlone,
  );

  it.effect(
    "reports the same unregistered set declared twice",
    () => reportsTheSameUnregisteredSetDeclaredTwi,
  );

  it.effect("accepts arrays built from named values", () => acceptsArraysBuiltFromNamedValues);

  it.effect("ignores files marked as generated", () => ignoresFilesMarkedAsGenerated);

  it.effect(
    "reports duplicates only between packages that can derive from each other",
    () => reportsDuplicatesOnlyBetweenPackagesTha,
  );
});

layer(fixtureLayer)("test files", (it) => {
  it.effect(
    "leaves constants in test files out of the owners",
    () => leavesTestConstantsOutOfOwners,
  );

  it.effect("leaves owned literals in test files alone", () => leavesOwnedLiteralsInTestsAlone);
});
