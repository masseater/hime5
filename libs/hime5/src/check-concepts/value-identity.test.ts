import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { allFindingsIn } from "./findings.test.support.ts";

/** @hime5 hime5.test.value-identity.with-effect */
const withEffect = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))({
  name: "fixture",
  dependencies: { effect: "4.0.0" },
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
