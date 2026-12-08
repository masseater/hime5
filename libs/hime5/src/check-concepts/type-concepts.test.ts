import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Array as Arr, pipe } from "effect";
import { expect } from "vite-plus/test";

import { conceptTagFindingsIn } from "./findings.test.support.ts";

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
