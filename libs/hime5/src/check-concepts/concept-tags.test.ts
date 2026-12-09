import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { conceptTagFindingsIn, findingsIn } from "./findings.test.support.ts";

/** @hime5 hime5.test.concept-tags.with-effect */
const withEffect = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))({
  name: "fixture",
  dependencies: { effect: "4.0.0" },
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
