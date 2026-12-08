import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Schema, Array as Arr, pipe } from "effect";
import { expect } from "vite-plus/test";

import { findingsIn } from "./findings.test.support.ts";

/**
 * Fixture package.json that depends on effect, so Schema values are analyzed.
 * @hime5 hime5.test.effect-schema.with-effect
 */
const withEffect = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))({
  name: "fixture",
  dependencies: { effect: "4.0.0" },
});

/**
 * Checks that sets of literals built with Schema.Literals or a union of Schema.Literal are compared
 * with the owner and reported when restated.
 * @hime5 hime5.test.effect-schema.reads-literal-sets
 */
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

/**
 * Checks that schemas spreading, annotating or embedding the owning schema are not reported as
 * duplicates.
 * @hime5 hime5.test.effect-schema.accepts-owner-derived
 */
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

layer(fixtureLayer)("Effect Schema", (it) => {
  it.effect(
    "reads literal sets from Schema.Literals and unions of Schema.Literal",
    () => readsLiteralSetsFromSchemaLiteralsAndUni,
  );

  it.effect("accepts schemas built from the owner", () => acceptsSchemasBuiltFromTheOwner);
});
