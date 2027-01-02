import type { JudgementCase } from "./judgement.test.fixture.ts";

/** @hime5 hime5.test.owners.order-status */
const ORDER_STATUS = `/** @hime5 order.status */
export const ORDER_STATUSES = ["draft", "published", "archived"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
`;

/** @hime5 hime5.test.owners.tsconfig */
const TSCONFIG =
  '{"compilerOptions":{"strict":true,"module":"nodenext","moduleResolution":"nodenext","noEmit":true,"skipLibCheck":true},"include":["src"]}';

/** @hime5 hime5.test.owners.effect-dependent */
const EFFECT_DEPENDENT = '{"name":"fixture","dependencies":{"effect":"4.0.0"}}';

/** @hime5 hime5.test.owners.owner-rule-cases */
export const OWNER_RULE_CASES: readonly JudgementCase[] = [
  {
    name: "reports sets that restate, extend or spell out an owner's values",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/use.ts": `import type { OrderStatus } from "./status.ts";
export type Local = "draft" | "published";
export type Wider = OrderStatus | "deleted";
export const set = (status: OrderStatus): OrderStatus => status;
set("draft");
`,
    },
    expected: [
      "src/use.ts:2 owner-value-set",
      "src/use.ts:3 owner-extension",
      "src/use.ts:5 owned-literal",
    ],
  },
  {
    name: "accepts sets derived from the owner",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/use.ts": `import { ORDER_STATUSES, type OrderStatus } from "./status.ts";
export type Published = Exclude<OrderStatus, "draft">;
export type Early = Extract<OrderStatus, "draft" | "published">;
export const copy = [...ORDER_STATUSES] as const;
export type Phase = OrderStatus | \`\${OrderStatus}:done\`;
`,
    },
    expected: [],
  },
  {
    name: "reports annotations that cannot register an owner",
    files: {
      "src/owners.ts": `/** @hime5 */
export const NAMELESS = ["a", "b"] as const;
/** @hime5 letters */
export const COUNT = 1;
/** @hime5 letters */
export type Letter = "a" | "b";
/** @hime5 colors */
export const COLORS = ["red", "blue"] as const;
/** @hime5 colors */
export const HUES = ["green", "cyan"] as const;
/** @hime5 tones */
export const TONES = ["red", "blue"] as const;
`,
    },
    expected: [
      "src/owners.ts:2 owner-annotation",
      "src/owners.ts:2 duplicate-value-set",
      "src/owners.ts:6 owner-annotation",
      "src/owners.ts:10 owner-annotation",
    ],
  },
  {
    name: "accepts arrays built from named values",
    files: {
      "src/flags.ts": `export const FLAGS = { read: 1, write: 2 } as const;
`,
      "src/a.ts": `import { FLAGS } from "./flags.ts";
export const a = [FLAGS.read, FLAGS.write];
`,
      "src/b.ts": `import { FLAGS } from "./flags.ts";
export const b = [FLAGS.write, FLAGS.read];
`,
      "src/c.ts": `import { FLAGS } from "./flags.ts";
type Flag = (typeof FLAGS)[keyof typeof FLAGS];
const READ: ReadonlySet<Flag> = new Set([FLAGS.read]);
const WRITE: ReadonlySet<Flag> = new Set([FLAGS.write]);
export const both = new Set([...READ, ...WRITE]);
export const listed = [...both];
`,
    },
    expected: [],
  },
  {
    name: "ignores files marked as generated",
    files: {
      ".gitattributes": `*.gen.ts linguist-generated
`,
      "src/routes.gen.ts": `export type Paths = "/" | "/feed";
export type To = "/" | "/feed";
`,
      "src/a.ts": `export type Mode = "light" | "dark";
`,
      "src/b.ts": `export const MODES = ["dark", "light"] as const;
`,
    },
    expected: ["src/a.ts:1 duplicate-value-set", "src/b.ts:1 duplicate-value-set"],
  },
  {
    name: "leaves keys that a type selects out of the value sets",
    files: {
      "one/package.json": '{"name":"one"}',
      "one/tsconfig.json": TSCONFIG,
      "one/src/a.ts": `/** @hime5 one.a.lit-by-distance */
export const LIT = { far: 0.2, near: 0.8 } as const;
export type Tone = (typeof LIT)["far" | "near"];
`,
      "two/package.json": '{"name":"two"}',
      "two/tsconfig.json": TSCONFIG,
      "two/src/b.ts": `export type Ring = "near" | "far";
`,
    },
    expected: [],
  },
  {
    name: "lets an owner that widens another keep the values it takes from it",
    files: {
      "base/package.json": '{"name":"base"}',
      "base/tsconfig.json": TSCONFIG,
      "base/src/platform.ts": `/** @hime5 base.platform.platform-by-name */
export const PLATFORM = { nico: "nico", youtube: "youtube" } as const;
`,
      "app/package.json": '{"name":"app"}',
      "app/tsconfig.json": TSCONFIG,
      "app/src/sort.ts": `import { PLATFORM } from "../../base/src/platform.js";
/** @hime5 app.sort.sort-by-name */
export const SORT = { ...PLATFORM, nicoLead: "nico-lead" } as const;
`,
    },
    expected: [],
  },
  {
    name: "judges duplicates by concept id and lets two concepts share values",
    files: {
      "src/a.ts": `/** @hime5 theme.modes */
export const MODES = ["light", "dark"] as const;
/** @hime5 print.modes */
export const PRINT_MODES = ["light", "dark"] as const;
/** @hime5 theme.modes */
export const DEFAULT_MODE = "light";
`,
    },
    expected: ["src/a.ts:6 owner-annotation"],
  },
  {
    name: "reports duplicates between packages that do not depend on each other",
    files: {
      "one/package.json": '{"name":"one","dependencies":{"shared":"workspace:*"}}',
      "one/tsconfig.json": TSCONFIG,
      "one/src/a.ts": `export type Mode = "light" | "dark";
`,
      "shared/package.json": '{"name":"shared"}',
      "shared/tsconfig.json": TSCONFIG,
      "shared/src/b.ts": `export const MODES = ["dark", "light"] as const;
`,
      "two/package.json": '{"name":"two"}',
      "two/tsconfig.json": TSCONFIG,
      "two/src/c.ts": `export type Theme = "dark" | "light";
`,
    },
    expected: [
      "one/src/a.ts:1 duplicate-value-set",
      "shared/src/b.ts:1 duplicate-value-set",
      "two/src/c.ts:1 duplicate-value-set",
    ],
  },
  {
    name: "lets numeric sets of two different concepts hold the same values",
    files: {
      "one/package.json": '{"name":"one"}',
      "one/tsconfig.json": TSCONFIG,
      "one/src/a.ts": `/** @hime5 one.a.rank */
export type Rank = 0 | 1 | 2;
export type Level = 3 | 4 | 5;
`,
      "two/package.json": '{"name":"two"}',
      "two/tsconfig.json": TSCONFIG,
      "two/src/b.ts": `/** @hime5 two.b.state */
export type State = 2 | 1 | 0;
export type Depth = 5 | 4 | 3;
`,
    },
    expected: ["one/src/a.ts:3 duplicate-value-set", "two/src/b.ts:3 duplicate-value-set"],
  },
  {
    name: "leaves constants in test files out of the owners",
    files: {
      "src/statuses.test.ts": `/** @hime5 order.test.statuses */
export const STATUSES = ["draft", "published", "archived"] as const;
`,
      "src/use.ts": `export type Status = "draft" | "published" | "archived";
`,
    },
    expected: ["src/use.ts:1 duplicate-value-set"],
  },
  {
    name: "leaves owned literals in test files alone",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/status.test.ts": `import type { OrderStatus } from "./status.ts";
export const set = (status: OrderStatus): OrderStatus => status;
set("draft");
`,
    },
    expected: [],
  },
  {
    name: "reads literal sets from Schema.Literals and unions of Schema.Literal",
    files: {
      "package.json": EFFECT_DEPENDENT,
      "src/a.ts": `import { Schema } from "effect";
/** @hime5 order.status */
export const OrderStatus = Schema.Literals(["draft", "published"]);
export const Restated = Schema.Literals(["draft", "published"]);
export const Unioned = Schema.Union([Schema.Literal("a"), Schema.Literal("b")]);
export const Listed = Schema.Literals(["b", "a"]);
`,
    },
    expected: [
      "src/a.ts:4 owner-value-set",
      "src/a.ts:5 duplicate-value-set",
      "src/a.ts:6 duplicate-value-set",
    ],
  },
  {
    name: "accepts schemas built from the owner",
    files: {
      "package.json": EFFECT_DEPENDENT,
      "src/a.ts": `import { Schema } from "effect";
/** @hime5 order.status */
export const OrderStatus = Schema.Literals(["draft", "published"]);
export const Spread = Schema.Literals([...OrderStatus.literals]);
export const Titled = OrderStatus.annotate({ title: "status" });
export const Order = Schema.Struct({ id: Schema.String, status: OrderStatus });
`,
    },
    expected: [],
  },
  {
    name: "detects raw owner literals in equality comparisons, switch cases, satisfies, and explicit returns",
    files: {
      "src/status.ts": `/** @hime5 order.status */
export const ORDER_STATUS = { draft: "draft", published: "published", archived: "archived" } as const;
export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];
`,
      "src/use.ts": `import type { OrderStatus } from "./status.ts";
export const eqRight = (status: OrderStatus): boolean => status === "draft";
export const neqLeft = (status: OrderStatus): boolean => "archived" !== status;
export const looseEq = (status: OrderStatus): boolean => status == "published";
export const looseNeq = (status: OrderStatus): boolean => "draft" != status;
export function label(status: OrderStatus): string {
  switch (status) {
    case "draft":
      return "D";
    case "published":
      return "P";
    default:
      return "A";
  }
}
export const directSatisfies = "draft" satisfies OrderStatus;
export const nestedSatisfies = { status: "published" } satisfies { readonly status: OrderStatus };
export function explicitReturn(): OrderStatus {
  return "draft";
}
export const arrowReturn = (): OrderStatus => "published";
export const implicitReturn = () => "draft";
`,
    },
    expected: [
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
    ],
  },
  {
    name: "accepts Schema.Enum <Schema>.enums.<name> bindings in all positions",
    files: {
      "package.json": EFFECT_DEPENDENT,
      "src/status.ts": `import { Schema } from "effect";
/** @hime5 order.status */
export const OrderStatus = Schema.Enum({ draft: "draft", published: "published" } as const);
export type OrderStatus = typeof OrderStatus.Type;
`,
      "src/use.ts": `import { OrderStatus } from "./status.ts";
export const isDraft = (status: OrderStatus): boolean => status === OrderStatus.enums.draft;
export const isNotPublished = (status: OrderStatus): boolean => OrderStatus.enums.published !== status;
export function describe(status: OrderStatus): OrderStatus {
  switch (status) {
    case OrderStatus.enums.draft:
      return OrderStatus.enums.draft;
    default:
      return OrderStatus.enums.published;
  }
}
export const checked = OrderStatus.enums.draft satisfies OrderStatus;
export const arrow = (): OrderStatus => OrderStatus.enums.published;
`,
    },
    expected: [],
  },
];

/** @hime5 hime5.test.owners.owner-every-cases */
export const OWNER_EVERY_CASES: readonly JudgementCase[] = [
  {
    name: "requires a concept on every module-scope constant that holds a value",
    files: {
      "src/values.ts": `/** @hime5 greeting */
export const GREETING = "hello";
/** @hime5 retry.limit How many times a request is retried. */
export const RETRIES = 3;
/** @hime5 layout.defaults */
export const LAYOUT = { columns: 2, gap: 8 };
export const FAREWELL = "bye";
const LIMITS = { low: 1, high: 9 };
export const double = (value: number): number => value * 2;
export function triple(value: number): number {
  const tripled = value * 3;
  return tripled;
}
export class Box {}
export const Boxed = class {};
export const limits = LIMITS;
declare const AMBIENT: string;
export const ambient = AMBIENT;
/**
 * @hime5 page.size How many rows a page holds.
 */
export const PAGE_SIZE = 20;
`,
    },
    expected: [
      "src/values.ts:4 concept-tag",
      "src/values.ts:7 concept-tag",
      "src/values.ts:8 concept-tag",
      "src/values.ts:16 concept-tag",
      "src/values.ts:18 concept-tag",
      "src/values.ts:22 concept-tag",
    ],
  },
  {
    name: "reads a schema inside another as the values of its constant",
    files: {
      "package.json": EFFECT_DEPENDENT,
      "src/a.ts": `import { Schema } from "effect";
/** @hime5 shop.theme */
export const THEME = Schema.NullOr(Schema.Literals(["light", "dark"]));
/** @hime5 shop.more */
export const MORE = Schema.Union([Schema.Literals(["one", "two"]), Schema.Literal("sepia")]);
/** @hime5 shop.form */
export const FORM = Schema.Struct({ mode: Schema.NullOr(Schema.Literals(["on", "off"])) });
`,
    },
    expected: [],
  },
  {
    name: "compares a schema inside another once",
    files: {
      "package.json": EFFECT_DEPENDENT,
      "src/a.ts": `import { Schema } from "effect";
/** @hime5 shop.theme */
export const THEME = ["light", "dark"] as const;
export const Chosen = Schema.NullOr(Schema.Literals(["light", "dark"]));
export const Used = Schema.NullOr(Schema.Literals(THEME));
`,
      "src/b.ts": `import { Schema } from "effect";
/** @hime5 css.scheme */
export const Scheme = Schema.NullOr(Schema.Literals(["light", "dark"]));
/** @hime5 css.scheme2 */
export const Scheme2 = Schema.Literals(["light", "dark"]).pipe(Schema.NullOr);
`,
    },
    expected: ["src/a.ts:4 owner-value-set"],
  },
  {
    name: "follows the type of a schema however it is indexed",
    files: {
      "package.json": EFFECT_DEPENDENT,
      "src/s.ts": `import { Schema } from "effect";
/** @hime5 shop.sides */
export const Side = Schema.Literals(["left", "right"]);
export type SideA = (typeof Side)["Type"];
export type SideB = typeof Side.Type;
/** @hime5 shop.entry */
export const Entry = Schema.Struct({ side: Side, other: Schema.Literals(["up", "down"]) });
`,
      "src/u.ts": `import type { SideA, SideB, Side, Entry } from "./s.ts";
export const a = (x: SideA) => x === "left";
export const b = (x: SideB) => x === "left";
export const d = (x: (typeof Side)["Type"]) => x === "left";
export const k = (x: (typeof Side)["Encoded"]) => x === "left";
export const l = (x: typeof Side.Encoded) => x === "left";
/** @hime5 u.m */
export const m: SideA = "left";
export const o = (x: (typeof Side)["literals"][number]) => x === "left";
export const p = (x: (typeof Entry)["Type"]["side"]) => x === "left";
`,
    },
    expected: [
      "src/u.ts:2 owned-literal",
      "src/u.ts:3 owned-literal",
      "src/u.ts:4 owned-literal",
      "src/u.ts:5 owned-literal",
      "src/u.ts:6 owned-literal",
      "src/u.ts:8 owned-literal",
      "src/u.ts:9 owned-literal",
      "src/u.ts:10 owned-literal",
    ],
  },
  {
    name: "rejects a tag wherever no concept can be",
    files: {
      "src/places.ts": `/** @hime5 door.default */
export default { light: "light", dark: "dark" } as const;
/** @hime5 door.width */
const WIDTH = 3;
/** @hime5 door.named */
export { WIDTH };
/** @hime5 door.space */
export namespace Limits { export const most = 3; }
/** @hime5 door.held */
export const held = {
  /** @hime5 door.held-width */
  WIDTH,
};
export class Queue {
  constructor(
    /** @hime5 door.limit */
    readonly limit: number,
  ) {}
}
/** @hime5 door.names */
export interface Names {
  /** @hime5 door.name */
  readonly [name: string]: string;
}
export const turn = (): number => {
  /** @hime5 door.turned */
  return 1;
};
`,
    },
    expected: [
      "src/places.ts:2 owner-annotation",
      "src/places.ts:6 owner-annotation",
      "src/places.ts:8 owner-annotation",
      "src/places.ts:12 owner-annotation",
      "src/places.ts:17 owner-annotation",
      "src/places.ts:23 owner-annotation",
      "src/places.ts:27 owner-annotation",
    ],
  },
  {
    name: "rejects a tag on a member that no concept reads",
    files: {
      "src/members.ts": `export class Door {
  /** @hime5 door.made */
  constructor(readonly width: number) {}
  /** @hime5 door.wide */
  get wide() { return this.width; }
  /** @hime5 door.open */
  open() { return this.width; }
}
/** @hime5 door.side */
export enum Side {
  /** @hime5 door.side-left */
  Left = "left",
}
/** @hime5 door.handle */
export interface Handle {
  /** @hime5 door.handle-turn */
  turn(): void;
}
`,
    },
    expected: [
      "src/members.ts:3 owner-annotation",
      "src/members.ts:5 owner-annotation",
      "src/members.ts:7 owner-annotation",
      "src/members.ts:10 owner-annotation",
      "src/members.ts:12 owner-annotation",
      "src/members.ts:17 owner-annotation",
    ],
  },
  {
    name: "accepts multi-tag single JSDoc blocks and rejects split blocks or descriptions",
    files: {
      "src/tags.ts": `/**
 * @hime5 page.limit
 * @internal
 * @stability experimental
 */
export const PAGE_LIMIT = 50;
/** @internal */
/** @hime5 page.split */
export const SPLIT_AFTER = 10;
/** @hime5 page.split-before */
/** @internal */
export const SPLIT_BEFORE = 20;
/**
 * @hime5 page.multiline-desc
 * Extra description line.
 */
export const MULTILINE_DESC = 30;
`,
    },
    expected: [
      "src/tags.ts:9 concept-tag",
      "src/tags.ts:12 concept-tag",
      "src/tags.ts:17 concept-tag",
    ],
  },
  {
    name: "requires @hime5 on Effect v4 Schema/Service/HttpApi/Rpc/Toolkit/Workflow consts but not classes or functions",
    files: {
      "package.json": EFFECT_DEPENDENT,
      "src/effect.ts": `import { Context, Effect, Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { Rpc, RpcGroup } from "effect/rpc";
import { Toolkit } from "effect/ai";
import { Workflow } from "effect/workflow";
export const UntaggedLiterals = Schema.Literals(["a", "b"]);
export const UntaggedStruct = Schema.Struct({ a: Schema.String });
export const UntaggedEnum = Schema.Enum({ c: "c", d: "d" } as const);
export const UntaggedSvc = Context.Service<"Svc", { readonly run: () => void }>("Svc");
export const UntaggedEp = HttpApiEndpoint.get("ep", "/ep");
export const UntaggedGrp = HttpApiGroup.make("grp").add(UntaggedEp);
export const UntaggedApi = HttpApi.make("api").add(UntaggedGrp);
export const UntaggedRpc = Rpc.make("my", { success: Schema.String });
export const UntaggedRpcGrp = RpcGroup.make(UntaggedRpc);
export const UntaggedTk = Toolkit.empty;
export const UntaggedWf = Workflow.make("wf", { payload: { a: Schema.String }, idempotencyKey: ({ a }) => a });
export class RealClass extends Schema.Class<RealClass>("RealClass")({ a: Schema.String }) {}
export class RealError extends Schema.TaggedError<RealError>()("RealError", { a: Schema.String }) {}
export const RealFn = Effect.fn("RealFn")(function* (x: number) { return x; });
declare const AMBIENT_SCHEMA: typeof UntaggedLiterals;
export const used = () => AMBIENT_SCHEMA;
`,
    },
    expected: [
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
    ],
  },
  {
    name: "exempts derived types and contracted data consts from requiring @hime5",
    files: {
      "src/derived.ts": `/** @hime5 order.status */
export const ORDER_STATUSES = ["draft", "published", "archived"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type Published = Exclude<OrderStatus, "draft">;
export type Early = Extract<OrderStatus, "draft" | "published">;
/** @hime5 order.record */
export interface OrderRecord {
  readonly id: string;
  readonly status: OrderStatus;
  readonly count: number;
}
export type Summary = Pick<OrderRecord, "id" | "status">;
export type WithoutCount = Omit<OrderRecord, "count">;
export type RecordId = OrderRecord["id"];
export interface SameRecord extends OrderRecord {}
/** @hime5 order.bad-pick */
export type BadPick = Pick<OrderRecord, "id">;
export const DEFAULT_ORDER: OrderRecord = { id: "1", status: ORDER_STATUSES[0], count: 0 };
export const SATISFIED_ORDER = { id: "2", status: ORDER_STATUSES[1], count: 1 } satisfies OrderRecord;
export const SUBSET: readonly OrderStatus[] = [ORDER_STATUSES[0], ORDER_STATUSES[1]];
`,
    },
    expected: ["src/derived.ts:17 concept-tag"],
  },
  {
    name: "reads the values that an optional property takes, whether or not it may be undefined",
    files: {
      "tsconfig.json":
        '{"compilerOptions":{"strict":true,"exactOptionalPropertyTypes":true,"module":"nodenext","moduleResolution":"nodenext","target":"esnext","noEmit":true,"skipLibCheck":true},"include":["src"]}',
      "src/status.ts": `/** @hime5 order.status */
export const ORDER_STATUSES = ["draft", "paid"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
/** @hime5 order.filter */
export interface Filter { readonly exact?: OrderStatus; readonly loose?: OrderStatus | undefined; readonly open: OrderStatus | null }
`,
      "src/use.ts": `import type { Filter } from "./status.ts";
export const byExact = (filter: Filter) => filter.exact === "draft";
export const byLoose = (filter: Filter) => filter.loose === "draft";
export const byOpen = (filter: Filter) => filter.open === "draft";
export const defaulted = ({ exact = "draft" }: Filter) => exact;
export const chosen = (filter: Filter) => filter.exact ?? "draft";
`,
    },
    expected: [
      "src/use.ts:2 owned-literal",
      "src/use.ts:3 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
    ],
  },
  {
    name: "compares the sets of fields of a schema, but not a schema that only names a list",
    files: {
      "package.json": EFFECT_DEPENDENT,
      "src/a.ts": `import { Array as Arr, Schema } from "effect";
/** @hime5 order.detail */
export const Detail = Schema.Literals(["index", "full"]);
/** @hime5 order.query */
export const Query = Schema.Struct({ detail: Schema.Literals(["index", "full"]) });
/** @hime5 order.store */
export const STORE = { memory: "memory", life: "life" } as const;
/** @hime5 order.chat */
export const CHAT = "chat-log";
const STORES = [STORE.memory, STORE.life] as const;
/** @hime5 order.origins */
export const ORIGINS = Arr.append(STORES, CHAT);
/** @hime5 order.entry */
export const Entry = Schema.Struct({ origin: Schema.Literals(ORIGINS) });
`,
    },
    expected: ["src/a.ts:5 owner-value-set"],
  },
  {
    name: "refuses a tag on a constant that holds a function or a class, and on the type of a module",
    files: {
      "src/a.ts": `/** @hime5 order.totalled */
export const totalled = () => 1;
/** @hime5 order.basket */
export const Basket = class {};
/** @hime5 order.totalled */
export const TOTALLED = "totalled-order";
export type Plain = typeof import("./b.ts");
export type Sent = (typeof import("./b.ts"))["sent"];
/** @hime5 order.tagged-module */
export type TaggedModule = typeof import("./b.ts");
`,
      "src/b.ts": `export const sent = () => 1;
`,
    },
    expected: ["src/a.ts:2 concept-tag", "src/a.ts:4 concept-tag", "src/a.ts:10 concept-tag"],
  },
  {
    name: "refuses a tag on a list built from an owner, however its type is written, but not on a mapping or one value",
    files: {
      "src/a.ts": `/** @hime5 order.status */
export const ORDER_STATUSES = ["draft", "published", "archived"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
/** @hime5 order.listed */
export const LISTED: readonly OrderStatus[] = [ORDER_STATUSES[0], ORDER_STATUSES[1]];
/** @hime5 order.spread */
export const SPREAD: readonly OrderStatus[] = [...ORDER_STATUSES];
/** @hime5 order.indexed */
export const INDEXED: readonly (typeof ORDER_STATUSES)[number][] = [ORDER_STATUSES[0], ORDER_STATUSES[1]];
/** @hime5 order.satisfied */
export const SATISFIED = [ORDER_STATUSES[0], ORDER_STATUSES[1]] as const satisfies readonly OrderStatus[];
/** @hime5 order.held */
export const HELD: ReadonlySet<OrderStatus> = new Set([ORDER_STATUSES[0], ORDER_STATUSES[1]]);
/** @hime5 order.starting */
export const STARTING: OrderStatus = ORDER_STATUSES[0];
/** @hime5 order.unseen */
export const UNSEEN: readonly OrderStatus[] = [];
/** @hime5 order.labels */
export const LABELS: Readonly<Record<OrderStatus, string>> = { draft: "A", published: "B", archived: "C" };
/** @hime5 order.status-by-code */
export const STATUS_BY_CODE: Readonly<Record<string, OrderStatus>> = { D: ORDER_STATUSES[0], P: ORDER_STATUSES[1] };
/** @hime5 order.status-by-key */
export const STATUS_BY_KEY = { d: ORDER_STATUSES[0], p: ORDER_STATUSES[1] } as const satisfies Readonly<Record<string, OrderStatus>>;
`,
    },
    expected: [
      "src/a.ts:5 concept-tag",
      "src/a.ts:7 concept-tag",
      "src/a.ts:9 concept-tag",
      "src/a.ts:11 concept-tag",
      "src/a.ts:13 concept-tag",
    ],
  },
  {
    name: "accepts Schema.Literals derived from object and Schema.Enum owners",
    files: {
      "package.json": EFFECT_DEPENDENT,
      "src/a.ts": `import { Schema } from "effect";
/** @hime5 order.status-map */
export const OWNER = { draft: "draft", published: "published" } as const;
export const FromObject = Schema.Literals([OWNER.draft, OWNER.published]);
export const ArrayFromObject = [OWNER.draft, OWNER.published] as const;
export const Extended = Schema.Literals([OWNER.draft, OWNER.published, "archived"]);
/** @hime5 order.phase */
export const Phase = Schema.Enum({ init: "init", done: "done" } as const);
export const FromEnum = Schema.Literals([Phase.enums.init, Phase.enums.done]);
`,
    },
    expected: ["src/a.ts:6 concept-tag"],
  },
  {
    name: "requires a concept on every module-scope type that no value derives",
    files: {
      "src/types.ts": `/** @hime5 order.status */
export const ORDER_STATUSES = ["draft", "published"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
/** @hime5 order.status-type */
export type TaggedStatus = (typeof ORDER_STATUSES)[number];
/** @hime5 order.shape */
export interface Order {
  readonly status: OrderStatus;
}
export interface Line {
  readonly count: number;
}
export type Mode = "light" | "dark";
/** @hime5 order.pair */
export type Pair = readonly [Order, Line];
export type Boxed<T> = { readonly value: T };
export const show = (order: Order): string => {
  type Local = { readonly order: Order };
  const local: Local = { order };
  return local.order.status;
};
`,
    },
    expected: [
      "src/types.ts:5 concept-tag",
      "src/types.ts:10 concept-tag",
      "src/types.ts:13 concept-tag",
      "src/types.ts:15 concept-name",
    ],
  },
  {
    name: "blocks cross-owner raw equal, subset, and extended value sets while allowing numeric coincidences",
    files: {
      "package.json": EFFECT_DEPENDENT,
      "src/canonical.ts": `import { Schema } from "effect";
/** @hime5 ui.theme-modes */
export const THEME_MODES = ["light", "dark", "system"] as const;
/** @hime5 ui.binary-choice */
export const BinaryChoice = Schema.Literals(["yes", "no"]);
/** @hime5 grid.columns */
export const GRID_COLUMNS = [1, 2, 3] as const;
`,
      "src/duplicates.ts": `import { Schema } from "effect";
export const REORDERED_CHOICE = ["no", "yes"] as const;
export const FormChoice = Schema.Literals(["yes", "no"]);
export const NARROW_MODES = ["light", "dark"] as const;
export const EXTENDED_CHOICE = ["yes", "no", "maybe"] as const;
/** @hime5 retry.backoff-steps */
export const BACKOFF_STEPS = [3, 2, 1] as const;
`,
    },
    expected: [
      "src/duplicates.ts:2 owner-value-set",
      "src/duplicates.ts:3 owner-value-set",
      "src/duplicates.ts:4 owner-value-set",
      "src/duplicates.ts:5 owner-extension",
    ],
  },
  {
    name: "exempts constants derived from owner symbols and rejects @hime5 tags on them",
    files: {
      "package.json": EFFECT_DEPENDENT,
      "src/owner.ts": `import { Schema } from "effect";
/** @hime5 order.status-map */
export const ORDER_STATUS = { draft: "draft", published: "published", archived: "archived" } as const;
export const ORDER_STATUSES = [ORDER_STATUS.draft, ORDER_STATUS.published] as const;
export const OrderStatusSchema = Schema.Literals(ORDER_STATUSES);
export const DirectSubsetSchema = Schema.Literals([ORDER_STATUS.draft, ORDER_STATUS.archived]);
export const AllStatusValues = Object.values(ORDER_STATUS);
/** @hime5 order.unnecessary-derived-tag */
export const TAGGED_DERIVED = [ORDER_STATUS.draft, ORDER_STATUS.published] as const;
`,
    },
    expected: ["src/owner.ts:9 concept-tag"],
  },
  {
    name: "does not register regular call results as value-set owners and detects owned-literal arguments",
    files: {
      "src/kinds.ts": `/** @hime5 syntax.file-kind */
export const FILE_KIND = { declaration: "Declaration", script: "Script" } as const;
export type FileKind = (typeof FILE_KIND)[keyof typeof FILE_KIND];
export declare function extensionsOf(kind: FileKind): readonly [".d.ts", ".d.mts"];
`,
      "src/use.ts": `import { extensionsOf } from "./kinds.ts";
/** @hime5 syntax.declaration-extensions */
export const DECLARATION = extensionsOf("Declaration");
/** @hime5 syntax.raw-extensions */
export const RAW_EXTENSIONS = [".d.ts", ".d.mts"] as const;
`,
    },
    expected: ["src/kinds.ts:4 owner-value-set", "src/use.ts:3 owned-literal"],
  },
  {
    name: "emits only owner-extension when a type adds values to an owner",
    files: {
      "src/owner.ts": `/** @hime5 order.statuses */
export const ORDER_STATUSES = ["draft", "published"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
`,
      "src/extend.ts": `import { ORDER_STATUSES, type OrderStatus } from "./owner.ts";
export type WiderAlias = OrderStatus | "deleted";
export type WiderQuery = (typeof ORDER_STATUSES)[number] | "archived";
`,
    },
    expected: ["src/extend.ts:2 owner-extension", "src/extend.ts:3 owner-extension"],
  },
  {
    name: "does not self-flag Schema.Literals owners wrapped in chained .annotate() or .pipe() calls",
    files: {
      "src/schema.ts": `import { Schema } from "effect";
/** @hime5 site.kind */
export const SiteSchema = Schema.Literals(["youtube", "file"]).annotate({ identifier: "Site" });
/** @hime5 prompt.source */
export const PromptSource = Schema.Literals(["user", "system"]).pipe(Schema.optionalKey);
`,
    },
    expected: [],
  },
  {
    name: "literals for a parameter that an owner bounds",
    files: {
      "src/status.ts": `/** @hime5 o.status */
export const STATUS = { open: "open-s", closed: "closed-s", void: "void-s" } as const;
export type Status = (typeof STATUS)[keyof typeof STATUS];
`,
      "src/a.ts": `import type { Status } from "./status.ts";
export const label = <S extends Status>(status: S): string => status;
export const all = <S extends Status>(...status: readonly S[]): readonly S[] => status;
export const named = <S extends string>(name: S): string => name;
export const first = (): string => label("open-s");
export const second = (): readonly Status[] => all("open-s");
export const third = (): string => named("open-s");
export const isOpen = <S extends Status>(status: S): boolean => status === "open-s";
`,
    },
    expected: ["src/a.ts:5 owned-literal", "src/a.ts:6 owned-literal", "src/a.ts:8 owned-literal"],
  },
  {
    name: "asks for no tag on a copy of a library shape or of library type names",
    files: {
      "package.json": '{"name":"fixture","dependencies":{"dep":"1.0.0"}}',
      "node_modules/dep/package.json": '{"name":"dep","version":"1.0.0","types":"index.d.ts"}',
      "node_modules/dep/index.d.ts": `export interface PageRequest { limit: number; offset: number; cursor: string }
export interface Leaf { kind: string }
export interface Branch { kind: string }
export interface Root { kind: string }
`,
      "src/a.ts": `import type { PageRequest } from "dep";
export interface OrderPage { limit: number; offset: number; cursor: string }
export const first = (page: PageRequest): number => page.limit;
export const NODES = ["Leaf", "Branch", "Root"] as const;
`,
    },
    expected: ["src/a.ts:2 library-shape", "src/a.ts:4 hand-written-names"],
  },
  {
    name: "one value of an owner held with the type of all its values",
    files: {
      "src/status.ts": `/** @hime5 o.status */
export const STATUS = { open: "open-s", closed: "closed-s", void: "void-s" } as const;
export type Status = (typeof STATUS)[keyof typeof STATUS];
`,
      "src/a.ts": `import { STATUS, type Status } from "./status.ts";
declare const isOpen: boolean;
export const FIRST = STATUS.open as Status;
export const CHOSEN = isOpen ? STATUS.open : STATUS.closed;
/** @hime5 a.tagged-first */
export const TAGGED_FIRST = STATUS.open as Status;
/** @hime5 a.tagged-chosen */
export const TAGGED_CHOSEN = isOpen ? STATUS.open : STATUS.closed;
`,
    },
    expected: ["src/a.ts:3 concept-tag", "src/a.ts:4 concept-tag"],
  },
  {
    name: "asks for no tag on a list of owned literals written with a cast",
    files: {
      "src/status.ts": `/** @hime5 o.status */
export const STATUS = { open: "open-s", closed: "closed-s", void: "void-s" } as const;
export type Status = (typeof STATUS)[keyof typeof STATUS];
`,
      "src/a.ts": `import type { Status } from "./status.ts";
export const LISTED = ["open-s", "closed-s"] as Status[];
export const GATHERED = new Set(["open-s"] as Status[]);
export const KEYED = { a: "open-s", b: "void-s" } as Record<string, Status>;
export const DEFAULTS = { title: "x-y", status: "open-s" } as { title: string; status: Status };
`,
    },
    expected: [
      "src/a.ts:2 owned-literal",
      "src/a.ts:2 owned-literal",
      "src/a.ts:3 owned-literal",
      "src/a.ts:4 owned-literal",
      "src/a.ts:4 owned-literal",
      "src/a.ts:5 concept-tag",
      "src/a.ts:5 owned-literal",
    ],
  },
  {
    name: "lists built from one value of an owner",
    files: {
      "src/status.ts": `/** @hime5 o.status */
export const STATUS = { open: "open-s", closed: "closed-s", void: "void-s" } as const;
`,
      "src/a.ts": `import { STATUS } from "./status.ts";
export const FINISHED = [STATUS.closed] as const;
export const FINISHED_SET = new Set([STATUS.closed]);
/** @hime5 a.tagged */
export const TAGGED = [STATUS.closed] as const;
`,
    },
    expected: ["src/a.ts:5 concept-tag"],
  },
  {
    name: "literals for a nullable parameter that an owner bounds",
    files: {
      "src/status.ts": `/** @hime5 o.status */
export const STATUS = { open: "open-s", closed: "closed-s", void: "void-s" } as const;
export type Status = (typeof STATUS)[keyof typeof STATUS];
`,
      "src/a.ts": `import type { Status } from "./status.ts";
export const isOpen = <S extends Status>(status?: S): boolean => status === "open-s";
export const isShut = <S extends Status>(status: S | null): boolean => status === "closed-s";
export const isShutNow = (): boolean => isShut("closed-s");
export const isOpenNow = (): boolean => isOpen("open-s");
`,
    },
    expected: [
      "src/a.ts:2 owned-literal",
      "src/a.ts:3 owned-literal",
      "src/a.ts:4 owned-literal",
      "src/a.ts:5 owned-literal",
    ],
  },
];

/** @hime5 hime5.test.owners.owner-message-cases */
export const OWNER_MESSAGE_CASES: readonly JudgementCase[] = [
  {
    name: "says that a generic type takes no tag",
    files: {
      "src/job.ts": `/** @hime5 app.job */
export interface Job<Asked> {
  readonly asked: Asked;
}
/** @hime5 app.pair */
export type Pair<Item> = readonly [Item, Item];
/** @hime5 app.run */
export function run(): void {}
`,
    },
    expected: [
      "src/job.ts:2 owner-annotation @hime5 does not go on a generic type, because it is a template and not a concept. Remove the tag.",
      "src/job.ts:6 owner-annotation @hime5 does not go on a generic type, because it is a template and not a concept. Remove the tag.",
      "src/job.ts:8 owner-annotation @hime5 registers a concept only on a module-scope const or a module-scope type that no value derives.",
    ],
  },
  {
    name: "names only the owner that bounds a type parameter",
    files: {
      "src/order.ts": `/** @hime5 o.sort-order */
export const SORT_ORDERS = ["asc", "desc"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];
/** @hime5 o.scroll-directions */
export const SCROLL_DIRECTIONS = ["asc", "desc", "none"] as const;
`,
      "src/a.ts": `import type { SortOrder } from "./order.ts";
export const bounded = <Order extends SortOrder>(order: Order): string => order;
export const listed = <Order extends SortOrder>(orders: readonly Order[]): number => orders.length;
export const held = <Order extends SortOrder>(options: { order: Order }): string => options.order;
export const first = (): string => bounded("asc");
export const second = (): number => listed(["asc"]);
export const third = (): string => held({ order: "asc" });
export const isUp = <Order extends SortOrder>(order: Order): boolean => order === "asc";
`,
    },
    expected: [
      'src/a.ts:5 owned-literal "asc" is a value of o.sort-order (SORT_ORDERS) at src/order.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/a.ts:6 owned-literal "asc" is a value of o.sort-order (SORT_ORDERS) at src/order.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/a.ts:7 owned-literal "asc" is a value of o.sort-order (SORT_ORDERS) at src/order.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/a.ts:8 owned-literal "asc" is a value of o.sort-order (SORT_ORDERS) at src/order.ts:2. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "names only the owner whose type stands beside a fallback",
    files: {
      "src/owners.ts": `/** @hime5 shop.order */
export const ORDER = ["draft", "paid"] as const;
export type Order = (typeof ORDER)[number];
/** @hime5 shop.invoice */
export const INVOICE = ["draft", "paid", "void"] as const;
`,
      "src/use.ts": `import type { Order } from "./owners.ts";
export const a = (o?: Order): boolean => o === "paid";
export const b = (o?: Order): boolean => { const s = o ?? "draft"; return s === "paid"; };
`,
    },
    expected: [
      'src/use.ts:2 owned-literal "paid" is a value of shop.order (ORDER) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:3 owned-literal "draft" is a value of shop.order (ORDER) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:3 owned-literal "paid" is a value of shop.order (ORDER) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "names the owner that bounds a property of an object that may be missing",
    files: {
      "src/owners.ts": `/** @hime5 o.levels */
export const LEVELS = ["debug", "info", "warn"] as const;
export type Level = (typeof LEVELS)[number];
`,
      "src/use.ts": `import type { Level } from "./owners.ts";
const write = <L extends Level>(options: { level?: L }): unknown => options;
const trace = <L extends Level>(options?: { level?: L }): unknown => options;
export const a = (): unknown => write({ level: "debug" });
export const b = (): unknown => trace({ level: "debug" });
`,
    },
    expected: [
      'src/use.ts:4 owned-literal "debug" is a value of o.levels (LEVELS) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:5 owned-literal "debug" is a value of o.levels (LEVELS) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "asks an object that a cast types for no tag when it holds only values of an owner",
    files: {
      "src/owners.ts": `/** @hime5 o.levels */
export const LEVELS = ["debug", "info", "warn"] as const;
export type Level = (typeof LEVELS)[number];
`,
      "src/use.ts": `import type { Level } from "./owners.ts";
export const SINKS = { console: "debug", file: "info" } as { console: Level; file: Level };
export const CONFIG = { title: "a b", level: "info" } as { title: string; level: Level };
`,
    },
    expected: [
      'src/use.ts:2 owned-literal "debug" is a value of o.levels (LEVELS) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:2 owned-literal "info" is a value of o.levels (LEVELS) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      "src/use.ts:3 concept-tag CONFIG holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/use.ts:3 owned-literal "info" is a value of o.levels (LEVELS) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
];
