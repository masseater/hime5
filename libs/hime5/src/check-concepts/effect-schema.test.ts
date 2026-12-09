import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Schema, Array as Arr, pipe } from "effect";
import { expect } from "vite-plus/test";

import { findingsIn } from "./findings.test.support.ts";

/** @hime5 hime5.test.effect-schema.with-effect */
const withEffect = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))({
  name: "fixture",
  dependencies: { effect: "4.0.0" },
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
