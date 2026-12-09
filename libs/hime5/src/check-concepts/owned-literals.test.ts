import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { findingsIn } from "./findings.test.support.ts";

/** @hime5 hime5.test.owned-literals.with-effect */
const withEffect = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))({
  name: "fixture",
  dependencies: { effect: "4.0.0" },
});

/** @hime5 hime5.test.owned-literals.status-owner */
const STATUS_OWNER = pipe(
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
      "src/status.ts": STATUS_OWNER,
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
