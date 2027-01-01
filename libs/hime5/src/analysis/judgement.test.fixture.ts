/** @hime5 hime5.test.judgement.case */
export interface JudgementCase {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  readonly expected: readonly string[];
}
/** @hime5 hime5.test.judgement.text-case */
export interface TextCase {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  readonly expected: Readonly<Record<string, string>>;
}
/** @hime5 hime5.test.judgement.output-case */
export interface OutputCase {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  readonly expected: string;
}
/** @hime5 hime5.test.judgement.tsconfig */
const TSCONFIG =
  '{"compilerOptions":{"strict":true,"module":"nodenext","moduleResolution":"nodenext","target":"esnext","noEmit":true,"skipLibCheck":true},"include":["src"]}';
/** @hime5 hime5.test.judgement.default-files */
export const DEFAULT_FILES: Readonly<Record<string, string>> = {
  "package.json": '{"name":"fixture","dependencies":{"sorter":"1.0.0"}}',
  "tsconfig.json": TSCONFIG,
};
/** @hime5 hime5.test.judgement.order-status */
const ORDER_STATUS = `/** @hime5 order.status */
export const ORDER_STATUSES = ["draft", "published", "archived"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
`;
/** @hime5 hime5.test.judgement.order-status-object */
const ORDER_STATUS_OBJECT = `/** @hime5 order.status */
export const ORDER_STATUS = { draft: "draft", published: "published", archived: "archived" } as const;
export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];
`;

/** @hime5 hime5.test.judgement.rule-cases */
export const RULE_CASES: readonly JudgementCase[] = [
  {
    name: "every position whose type is the owner's",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/use.ts": `import type { OrderStatus } from "./status.ts";
export const choose = (isNew: boolean): OrderStatus | undefined => (isNew ? "draft" : undefined);
export const keeper = { first(): OrderStatus | undefined { return "draft"; } };
export const inner = function (): OrderStatus | undefined { return "draft"; };
export class Job { status?: OrderStatus; constructor(status: OrderStatus) { this.status = status; } }
export const made = new Job("draft");
export interface Patch { readonly status?: OrderStatus }
export const patch: Patch = { status: "draft" };
declare function current(): OrderStatus | undefined;
export const isDraft = (): boolean => current() === "draft";
declare function save(id: string, status?: OrderStatus): void;
save("a", "draft");
export const like: Partial<Pick<Job, "status">> = { status: "draft" };
export const start: OrderStatus | undefined = "draft";
export const wrapped = (): OrderStatus | undefined => { return ("draft"); };
`,
    },
    expected: [
      "src/use.ts:2 owned-literal",
      "src/use.ts:3 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:14 owned-literal",
      "src/use.ts:15 owned-literal",
    ],
  },
  {
    name: "the positions whose type comes from the owner without naming it",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/use.ts": `import { ORDER_STATUSES } from "./status.ts";
type Status = (typeof ORDER_STATUSES)[number];
export const rows: readonly (readonly [string, (typeof ORDER_STATUSES)[number]])[] = [["x", "draft"]];
declare function take(given: { readonly status: (typeof ORDER_STATUSES)[number] }): void;
take({ status: "draft" });
export const open = (status: Exclude<Status, "archived">): boolean => status === "draft";
for (const status of ORDER_STATUSES) { if (status === "draft") { take({ status }); } }
export const found = ORDER_STATUSES.filter((status) => status === "draft");
export const has = ORDER_STATUSES.includes("draft");
export const named = (by: ReadonlyMap<string, Status>): boolean => by.get("x") === "draft";
export const taken = ({ status }: { readonly status: Status }): boolean => status === "draft";
export const loose = (status: string): boolean => status === "draft";
export const other = (shade: "draft" | "pale"): boolean => shade === "draft";
`,
    },
    expected: [
      "src/use.ts:3 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:11 owned-literal",
    ],
  },
  {
    name: "the positions of an array owner that only the flow of the value tells",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/use.ts": `import type { OrderStatus } from "./status.ts";
export const reset = (job: { status: OrderStatus }): void => { job.status = "draft"; };
declare function read(): OrderStatus;
export const check = (): boolean => { const found = read(); return found === "draft"; };
export const list: readonly OrderStatus[] = ["draft"];
export const or = (given?: OrderStatus): OrderStatus => given ?? "draft";
export const later = async (): Promise<OrderStatus> => "draft";
export const withDefault = (status: OrderStatus = "draft"): OrderStatus => status;
export const taken = ({ status = "draft" }: { status?: OrderStatus }): OrderStatus => status;
export class Held { status: OrderStatus = "draft"; }
export function* each(): Generator<OrderStatus> { yield "draft"; }
export const plain = (): OrderStatus => \`draft\`;
`,
    },
    expected: [
      "src/use.ts:2 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:12 owned-literal",
    ],
  },
  {
    name: "the same positions when the owner is an object",
    files: {
      "src/status.ts": ORDER_STATUS_OBJECT,
      "src/use.ts": `import type { OrderStatus } from "./status.ts";
export const reset = (job: { status: OrderStatus }): void => { job.status = "draft"; };
declare function read(): OrderStatus;
export const check = (): boolean => { const found = read(); return found === "draft"; };
export const list: readonly OrderStatus[] = ["draft"];
export const or = (given?: OrderStatus): OrderStatus => given ?? "draft";
export const later = async (): Promise<OrderStatus> => "draft";
export const withDefault = (status: OrderStatus = "draft"): OrderStatus => status;
export const taken = ({ status = "draft" }: { status?: OrderStatus }): OrderStatus => status;
export class Held { status: OrderStatus = "draft"; }
export function* each(): Generator<OrderStatus> { yield "draft"; }
export const plain = (): OrderStatus => \`draft\`;
`,
    },
    expected: [
      "src/use.ts:2 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:12 owned-literal",
    ],
  },
  {
    name: "a map keyed by one owner whose values are another set",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/use.ts": `import type { OrderStatus } from "./status.ts";
export const NEXT: Readonly<Record<OrderStatus, OrderStatus>> = { draft: "published", published: "archived", archived: "archived" };
export const LANES: Readonly<Record<OrderStatus, "draft" | "side">> = { draft: "draft", published: "side", archived: "side" };
export const pairs: readonly { readonly status: OrderStatus; readonly lane: "draft" | "side" }[] = [{ status: "draft", lane: "draft" }];
`,
    },
    expected: [
      "src/use.ts:2 owned-literal",
      "src/use.ts:2 owned-literal",
      "src/use.ts:2 owned-literal",
      "src/use.ts:3 owner-extension",
      "src/use.ts:4 owned-literal",
    ],
  },
  {
    name: "a JSX attribute",
    files: {
      "src/status.ts": ORDER_STATUS,
      "tsconfig.json":
        '{"compilerOptions":{"strict":true,"module":"nodenext","moduleResolution":"nodenext","target":"esnext","noEmit":true,"skipLibCheck":true,"jsx":"preserve"},"include":["src"]}',
      "src/use.tsx": `import type { OrderStatus } from "./status.ts";
declare global { namespace JSX { interface Element {} interface ElementAttributesProperty { props: {} } } }
declare function Badge(props: { readonly status: OrderStatus }): JSX.Element;
export const badge = (): JSX.Element => <Badge status={"draft"} />;
export const text = (): JSX.Element => <Badge status="draft" />;
`,
    },
    expected: ["src/use.tsx:4 owned-literal", "src/use.tsx:5 owned-literal"],
  },
  {
    name: "only the literals that an exact owner type takes",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/use.ts": `import type { OrderStatus } from "./status.ts";
declare function loose(status: OrderStatus | (string & {})): void;
export type Wide = OrderStatus | "deleted";
declare function wide(status: Wide): void;
loose("draft");
wide("deleted");
`,
    },
    expected: ["src/use.ts:3 owner-extension"],
  },
  {
    name: "an enum that restates an owner or another set, but not enums of numbers",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/b.ts": `export enum Status { Draft = "draft", Published = "published", Archived = "archived" }
`,
      "src/c.ts": `export enum Mode { A = "m1", B = "m2" }
export type Modes = "m1" | "m2";
export enum First { A, B }
export enum Second { A, B }
`,
    },
    expected: [
      "src/b.ts:1 owner-value-set",
      "src/c.ts:1 duplicate-value-set",
      "src/c.ts:2 duplicate-value-set",
    ],
  },
  {
    name: "an optional set that restates an owner",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/b.ts": `export type Maybe = "draft" | "published" | "archived" | undefined;
export type Empty = "draft" | "published" | "archived" | null;
`,
    },
    expected: ["src/b.ts:1 owner-value-set", "src/b.ts:2 owner-value-set"],
  },
  {
    name: "a map that gives two keys one value, which is no set",
    files: {
      "src/a.ts": `/** @hime5 a.colors */
export const COLORS = { low: "green", mid: "green", high: "red" } as const;
`,
      "src/b.ts": `export type Color = "green" | "red";
`,
      "src/c.ts": `/** @hime5 c.access */
export const ACCESS = ["green", "red"] as const;
export type Access = (typeof ACCESS)[number];
/** @hime5 c.grants */
export const GRANTS = { one: "green", two: "green", three: "red" } as const satisfies Record<string, string>;
`,
    },
    expected: ["src/b.ts:1 owner-value-set"],
  },
  {
    name: "an owner with many properties",
    files: {
      "src/a.ts": `/** @hime5 a.big */
export const BIG = { k0: "v0", k1: "v1", k2: "v2", k3: "v3", k4: "v4", k5: "v5", k6: "v6", k7: "v7", k8: "v8", k9: "v9", k10: "v10", k11: "v11", k12: "v12", k13: "v13", k14: "v14", k15: "v15", k16: "v16", k17: "v17", k18: "v18", k19: "v19", k20: "v20", k21: "v21", k22: "v22", k23: "v23", k24: "v24", k25: "v25", k26: "v26", k27: "v27", k28: "v28", k29: "v29", k30: "v30", k31: "v31", k32: "v32", k33: "v33", k34: "v34", k35: "v35", k36: "v36", k37: "v37", k38: "v38", k39: "v39", k40: "v40", k41: "v41", k42: "v42", k43: "v43", k44: "v44", k45: "v45", k46: "v46", k47: "v47", k48: "v48", k49: "v49", k50: "v50", k51: "v51", k52: "v52", k53: "v53", k54: "v54", k55: "v55", k56: "v56", k57: "v57", k58: "v58", k59: "v59", k60: "v60", k61: "v61", k62: "v62", k63: "v63", k64: "v64" } as const;
`,
      "src/b.ts": `export const few = ["v1", "v2"] as const;
`,
    },
    expected: ["src/b.ts:1 owner-value-set"],
  },
  {
    name: "sets derived through another binding, but not through a function",
    files: {
      "src/c.ts": `/** @hime5 a.base */
export const BASE = ["a1", "b1"] as const;
export const MID = [...BASE] as const;
export const WIDE = [...MID, "c1"] as const;
`,
      "src/d.ts": `/** @hime5 b.base */
export const BASE = ["a2", "b2"] as const;
export const mid = () => [...BASE] as const;
export const WIDE = [...mid(), "c2", "d2"] as const;
`,
    },
    expected: ["src/d.ts:4 owner-extension"],
  },
  {
    name: "a file that TypeScript does not check",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/a.ts": `// @ts-nocheck
export type Kept = "draft" | "archived";
`,
    },
    expected: ["src/a.ts:2 owner-value-set"],
  },
  {
    name: "a type that widens a tagged type",
    files: {
      "src/c.ts": `/** @hime5 a.mode */
export type Mode = "light" | "dark";
export type Wider = Mode | "dim";
`,
    },
    expected: ["src/c.ts:3 owner-extension"],
  },
  {
    name: "a set that widens one owner with a value of another",
    files: {
      "src/c.ts": `/** @hime5 a.colors */
export const COLORS = ["red", "green"] as const;
/** @hime5 a.cool */
export const COOL = ["blue", "cyan"] as const;
/** @hime5 a.wide */
export const WIDE = [...COLORS, "blue"] as const;
`,
    },
    expected: [],
  },
  {
    name: "a set that only looks like part of a large owner",
    files: {
      "src/a.ts": `/** @hime5 a.all */
export const ALL = ["n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8", "n9", "n10"] as const;
`,
      "src/b.ts": `export const NINE = ["n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8", "n9", "zz"] as const;
`,
    },
    expected: [],
  },
  {
    name: "an object that only collects named values",
    files: {
      "src/p.ts": `/** @hime5 p.a */
export const A = "draft";
/** @hime5 p.b */
export const B = "archived";
`,
      "src/q.ts": `import { A, B } from "./p.ts";
export const named = { a: A, b: B } as const;
`,
    },
    expected: [],
  },
  {
    name: "tsconfig files in build output and hidden directories",
    files: {
      "src/status.ts": ORDER_STATUS,
      "dist/tsconfig.json": TSCONFIG,
      "dist/src/a.ts": `export type S = "draft" | "archived";
`,
      ".cache/tsconfig.json": TSCONFIG,
      ".cache/src/a.ts": `export type S = "draft" | "archived";
`,
    },
    expected: [],
  },
];
/** @hime5 hime5.test.judgement.message-cases */
export const MESSAGE_CASES: readonly JudgementCase[] = [
  {
    name: "names and ids that say only a number, an order or a kind of data",
    files: {
      "src/a.ts": `/** @hime5 a.limit.one */
export const ONE = 1;
/** @hime5 a.first-page */
export const FIRST_ITEM = 1;
/** @hime5 a.rows.value */
export const ROW_HEIGHT = 20;
/** @hime5 a.single-shard-limit */
export const SINGLE_SHARD_LIMIT = 1;
/** @hime5 a.result */
export interface Result { readonly total: number }
/** @hime5 a.$ */
export const $ = 3;
`,
    },
    expected: [
      "src/a.ts:2 concept-name The name ONE and the last part of the concept id a.limit.one say only a number, an order or a kind of data. Name the declaration and its concept after what it means, and give each meaning that it is used with a declaration of its own.",
      "src/a.ts:4 concept-name The name FIRST_ITEM says only a number, an order or a kind of data. Name the declaration and its concept after what it means, and give each meaning that it is used with a declaration of its own.",
      "src/a.ts:6 concept-name The last part of the concept id a.rows.value says only a number, an order or a kind of data. Name the declaration and its concept after what it means, and give each meaning that it is used with a declaration of its own.",
      "src/a.ts:10 concept-name The name Result and the last part of the concept id a.result say only a number, an order or a kind of data. Name the declaration and its concept after what it means, and give each meaning that it is used with a declaration of its own.",
    ],
  },
  {
    name: "numbers in the form that JavaScript prints",
    files: {
      "src/a.ts": `/** @hime5 a.sizes */
export const SIZES = [1e21, -0.5, 1e-7] as const;
export type Same = 1e21 | -0.5 | 1e-7;
`,
    },
    expected: [
      "src/a.ts:3 owner-value-set The values -0.5 | 1e-7 | 1e+21 are owned by a.sizes (SIZES) at src/a.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.",
    ],
  },
  {
    name: "the values that an extension adds",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/mail.ts": `/** @hime5 mail.status */
export const MAIL = ["draft", "sent"] as const;
`,
      "src/all.ts": `export const ALL = ["draft", "published", "archived", "sent", "new"] as const;
`,
    },
    expected: [
      'src/all.ts:1 owner-extension This set adds "new" to mail.status (MAIL) at src/mail.ts:2, order.status (ORDER_STATUSES) at src/status.ts:2. Add the values to the owner, or write the wider set as a constant that spreads the owner and has an @hime5 tag of its own, and derive every type from that constant. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
    ],
  },
  {
    name: "a concept that two files register",
    files: {
      "src/c.ts": `/** @hime5 c.raw */
export type Raw = "r1" | "r2";
/** @hime5 c.ids */
export type Ids = 31 | 32;
/** @hime5 c.ids */
export type Ids3 = 41 | 42;
`,
      "src/d.ts": `/** @hime5 d.raw */
export type Raw = "r1" | "r2";
/** @hime5 d.ids */
export type Ids = 31 | 32;
/** @hime5 c.ids */
export type Ids3 = 41 | 42;
`,
    },
    expected: [
      "src/c.ts:6 owner-annotation The concept c.ids is already defined at src/c.ts:4.",
      "src/d.ts:6 owner-annotation The concept c.ids is already defined at src/c.ts:4.",
    ],
  },
  {
    name: "the copies that no concept of their own holds",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/a.test.ts": `/** @hime5 test.mode */
export const M = ["t1", "t2"] as const;
`,
      "src/a.ts": `import { ORDER_STATUSES } from "./status.ts";
/** @hime5 a.mail */
export const MAIL = ["draft", "published"] as const;
/** @hime5 a.wider */
export type Wider = "draft" | "published" | "archived" | "deleted";
/** @hime5 a.letter */
export interface Letter { readonly state: "draft" | "archived"; }
export const PART = ["published", "archived"] as const;
export type Rest = "draft" | "archived";
/** @hime5 a.copy */
export const COPY = ORDER_STATUSES;
`,
    },
    expected: [
      'src/a.ts:7 owner-value-set The values "archived" | "draft" are owned by order.status (ORDER_STATUSES) at src/status.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
      'src/a.ts:8 owner-value-set The values "archived" | "published" are owned by order.status (ORDER_STATUSES) at src/status.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
      'src/a.ts:9 owner-value-set The values "archived" | "draft" are owned by order.status (ORDER_STATUSES) at src/status.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
    ],
  },
  {
    name: "the library types that flow into a restated set",
    files: {
      "node_modules/sorter/package.json": '{"name":"sorter","types":"./index.d.ts"}',
      "node_modules/sorter/index.d.ts": `export type Order = "asc" | "desc" | "none";
export declare function sort(order: Order): void;
export declare function move(direction: "up" | "down"): void;
`,
      "src/a.ts": `import { move, sort } from "sorter";
type Step = "up" | "down" | "left";
export const go = (step: Step): void => { if (step !== "left") { move(step); } };
export const turn = (way: "up" | "down"): void => move(way);
type Local = "asc" | "desc";
export const run = (local: Local): void => sort(local);
`,
    },
    expected: [
      'src/a.ts:4 library-value-set The values "down" | "up" restate a dependency type: direction of move from sorter. Derive this set from the library type. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
      'src/a.ts:5 library-value-set The values "asc" | "desc" restate a dependency type: Order from sorter. Derive this set from the library type. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
    ],
  },
  {
    name: "the first three of the library types",
    files: {
      "node_modules/sorter/package.json": '{"name":"sorter","types":"./index.d.ts"}',
      "node_modules/sorter/index.d.ts": `export type A = "asc" | "desc";
export type B = "asc" | "desc" | "x";
export type C = "asc" | "desc" | "y";
export type D = "asc" | "desc" | "z";
export declare function move(direction: "up" | "down"): void;
`,
      "src/a.ts": `import { move, type A } from "sorter";
export type Direction = "asc" | "desc";
type Step = "up" | "down";
export const go = (step: Step): void => { move(step); move(step); };
export type Use = readonly A[];
`,
    },
    expected: [
      'src/a.ts:2 library-value-set The values "asc" | "desc" restate a dependency type: A from sorter, B from sorter, C from sorter and 1 more. Derive this set from the library type. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
      'src/a.ts:3 library-value-set The values "down" | "up" restate a dependency type: direction of move from sorter. Derive this set from the library type. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
    ],
  },
  {
    name: "a library set that only an untagged set restates",
    files: {
      "node_modules/sorter/package.json": '{"name":"sorter","types":"./index.d.ts"}',
      "node_modules/sorter/index.d.ts": `export type Order = "asc" | "desc" | "none";
export declare function sort(order: Order): void;
export declare function move(direction: "up" | "down"): void;
`,
      "src/a.ts": `import type { Order } from "sorter";
/** @hime5 a.direction */
export const DIRECTIONS = ["asc", "desc"] as const;
export type Trend = "asc" | "desc";
export type Use = readonly Order[];
`,
    },
    expected: [
      'src/a.ts:4 owner-value-set The values "asc" | "desc" are owned by a.direction (DIRECTIONS) at src/a.ts:3. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
    ],
  },
  {
    name: "only the shapes that a library type gives in full",
    files: {
      "node_modules/sorter/package.json": '{"name":"sorter","types":"./index.d.ts"}',
      "node_modules/sorter/index.d.ts": `export type Order = "asc" | "desc";
export interface Page { order: Order; limit: number; offset: number; cursor: string }
export interface Long { total: number; order: Order; limit: number; offset: number; cursor: string }
export interface Loose { first: any; second: string; third: number }
export interface Vague { uno: unknown; dos: string; tres: number }
export interface Wide { wa: string | number; wb: string; wc: number }
export interface Narrow { na: string; nb: string; nc: number }
export interface Two { ta: string; tb: string }
export interface Err extends Error { code: string; path: string }
export declare function three(given: { xa: string; xb: number; xc: string }): void;
`,
      "src/a.ts": `import { three, type Order } from "sorter";
export interface PageCopy { order: Order; limit: number; offset: number }
export interface LooseCopy { first: string; second: string; third: number }
export interface VagueCopy { uno: unknown; dos: string; tres: number }
export interface WideCopy { wa: string; wb: string; wc: number }
export interface NarrowCopy { na: string | number; nb: string; nc: number }
export interface TwoCopy { ta: string; tb: string }
export interface ErrCopy { name: string; message: string; code: string }
interface Third { xa: string; xb: number; xc: string }
export const go = (third: Third): void => { three(third); three(third); };
`,
    },
    expected: [
      "src/a.ts:2 library-shape This shape copies Page from sorter, Long from sorter. Derive it from the library type, for example with Pick, instead of copying its properties.",
      "src/a.ts:9 library-shape This shape copies given of three from sorter. Derive it from the library type instead of copying its properties.",
    ],
  },
  {
    name: "no generic shape and no augmentation of the library",
    files: {
      "node_modules/sorter/package.json": '{"name":"sorter","types":"./index.d.ts"}',
      "node_modules/sorter/index.d.ts": `export interface Options { oa: string; ob: string; oc: number }
`,
      "src/a.ts": `import type { Options } from "sorter";
declare module "sorter" { interface Extra { oa: string; ob: string; oc: number } }
export interface Generic<T> { oa: string; ob: string; oc: number }
export type Use = readonly Options[];
`,
    },
    expected: [],
  },
  {
    name: "the declarations that the module format of the file resolves to",
    files: {
      "package.json": '{"name":"fixture","type":"module","dependencies":{"sorter":"1.0.0"}}',
      "node_modules/sorter/package.json":
        '{"name":"sorter","exports":{".":{"import":"./module.js","types":"./index.d.ts"}}}',
      "node_modules/sorter/module.d.ts": `export interface Ours { k1: string; k2: string; k3: string }
`,
      "node_modules/sorter/index.d.ts": `export interface Theirs { q1: string; q2: string; q3: string }
`,
      "src/a.ts": `import type {} from "sorter";
export interface C { k1: string; k2: string; k3: string }
export interface D { q1: string; q2: string; q3: string }
`,
      "src/b.cts": `import type {} from "sorter";
`,
    },
    expected: [
      "src/a.ts:2 library-shape This shape copies Ours from sorter. Use the library type instead of copying it.",
    ],
  },
  {
    name: "the declarations for require in a CommonJS package",
    files: {
      "node_modules/sorter/package.json":
        '{"name":"sorter","exports":{".":{"import":"./module.js","types":"./index.d.ts"}}}',
      "node_modules/sorter/module.d.ts": `export interface Ours { k1: string; k2: string; k3: string }
`,
      "node_modules/sorter/index.d.ts": `export interface Theirs { q1: string; q2: string; q3: string }
`,
      "src/a.ts": `import type {} from "sorter";
export interface C { k1: string; k2: string; k3: string }
export interface D { q1: string; q2: string; q3: string }
`,
    },
    expected: [
      "src/a.ts:3 library-shape This shape copies Theirs from sorter. Use the library type instead of copying it.",
    ],
  },
  {
    name: "manifests that start with a byte order mark",
    files: {
      "package.json": '\uFEFF{"name":"fixture","dependencies":{"sorter":"1.0.0"}}',
      "node_modules/sorter/package.json": '\uFEFF{"name":"sorter","types":"./index.d.ts"}',
      "node_modules/sorter/index.d.ts": `export interface Bom { z1: string; z2: string; z3: string }
export type Other = "v1" | "v2";
`,
      "src/a.ts": `import type { Other } from "sorter";
export type O = readonly Other[];
export interface E { z1: string; z2: string; z3: string }
export type V = "v1" | "v2";
`,
    },
    expected: [
      "src/a.ts:3 library-shape This shape copies Bom from sorter. Use the library type instead of copying it.",
      'src/a.ts:4 library-value-set The values "v1" | "v2" restate a dependency type: Other from sorter. Derive this set from the library type. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
    ],
  },
  {
    name: "a package that only optionalDependencies names, without a types field",
    files: {
      "package.json": '{"name":"fixture","optionalDependencies":{"sorter":"1.0.0"}}',
      "node_modules/sorter/package.json": '{"name":"sorter"}',
      "node_modules/sorter/index.d.ts": `export type Way = "v1" | "v2";
`,
      "src/a.ts": `import type { Way } from "sorter";
export type V = "v1" | "v2";
export type Use = readonly Way[];
`,
    },
    expected: [
      'src/a.ts:2 library-value-set The values "v1" | "v2" restate a dependency type: Way from sorter. Derive this set from the library type. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
    ],
  },
  {
    name: "a package of the same workspace",
    files: {
      "package.json": '{"name":"root"}',
      "tsconfig.json": '{"files":[]}',
      "packages/b/package.json": '{"name":"@x/b","types":"./index.d.ts"}',
      "packages/b/index.d.ts": `export interface Loc { w1: string; w2: string; w3: string }
`,
      "packages/a/package.json": '{"name":"@x/a","dependencies":{"@x/b":"workspace:*"}}',
      "packages/a/node_modules/@x/b/package.json": '{"name":"@x/b","types":"./index.d.ts"}',
      "packages/a/node_modules/@x/b/index.d.ts": `export interface Loc { w1: string; w2: string; w3: string }
`,
      "packages/a/tsconfig.json": TSCONFIG,
      "packages/a/src/a.ts": `import type { Loc } from "@x/b";
export interface Copy { w1: string; w2: string; w3: string }
export type Use = readonly Loc[];
`,
    },
    expected: [],
  },
  {
    name: "lists that share a name",
    files: {
      "src/one.ts": `export type One = "n-a" | "n-b";
`,
      "src/two.ts": `export type Two = "n-a" | "n-c";
`,
      "src/a.ts": `export const a = "n-a";
`,
      "src/b.ts": `export const b = "n-b";
`,
      "src/c.ts": `export const c = "n-c";
`,
    },
    expected: [
      'src/one.ts:1 hand-written-names The names "n-a" | "n-b" are listed by hand, but "n-a" | "n-b" are each written in another module (src/a.ts, src/b.ts). Type those values with this list, or build this list from them, so that adding one does not mean editing two places.',
      'src/two.ts:1 hand-written-names The names "n-a" | "n-c" are listed by hand, but "n-a" | "n-c" are each written in another module (src/a.ts, src/c.ts). Type those values with this list, or build this list from them, so that adding one does not mean editing two places.',
    ],
  },
  {
    name: "too few of the names",
    files: {
      "src/one.ts": `export type One = "n-a" | "n-b" | "n-c" | "n-d";
`,
      "src/a.ts": `export const a = "n-a";
`,
      "src/b.ts": `export const b = "n-b";
`,
    },
    expected: [],
  },
  {
    name: "three of four names",
    files: {
      "src/all.ts": `export type All = "one-a" | "two-b" | "three-c" | "four-d";
`,
      "src/a.ts": `export const a = "one-a";
`,
      "src/b.ts": `export const b = "two-b";
`,
      "src/c.ts": `export const c = "three-c";
`,
    },
    expected: [
      'src/all.ts:1 hand-written-names The names "four-d" | "one-a" | "three-c" | "two-b" are listed by hand, but "one-a" | "three-c" | "two-b" are each written in another module (src/a.ts, src/c.ts, src/b.ts). Type those values with this list, or build this list from them, so that adding one does not mean editing two places.',
    ],
  },
  {
    name: "a name that the list's own file writes",
    files: {
      "src/one.ts": `export type One = "n-a" | "n-b";
export const again = "n-a";
`,
      "src/b.ts": `export const b = "n-b";
`,
    },
    expected: [],
  },
  {
    name: "names of several files",
    files: {
      "src/poles.ts": `export type Pole = "north-pole" | "south-pole";
export type Side = "left-side" | "right-side";
export type Pair = "five-e" | "six-f";
`,
      "src/a.ts": `export const a = "north-pole";
export const b = "left-side";
`,
      "src/b.ts": `export const a = "north-pole";
export const b = "left-side";
`,
      "src/c.ts": `export const a = "south-pole";
export const b = "left-side";
`,
      "src/d.ts": `export const b = "right-side";
export const pair = { left: "five-e", right: "six-f" };
`,
    },
    expected: [
      'src/b.ts:1 duplicate-text "north-pole" is already the value of a at src/a.ts:1. Import that constant instead of declaring the text again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
      'src/b.ts:2 duplicate-text "left-side" is already the value of b at src/a.ts:2. Import that constant instead of declaring the text again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
      'src/c.ts:2 duplicate-text "left-side" is already the value of b at src/a.ts:2. Import that constant instead of declaring the text again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it with an @hime5 id of its own.',
      'src/poles.ts:1 hand-written-names The names "north-pole" | "south-pole" are listed by hand, but "north-pole" | "south-pole" are each written in another module (src/a.ts, src/b.ts, src/c.ts). Type those values with this list, or build this list from them, so that adding one does not mean editing two places.',
    ],
  },
  {
    name: "parts of a longer list",
    files: {
      "src/big.ts": `export type Big = "b1" | "b2" | "b3" | "b4" | "b5";
`,
      "src/small.ts": `import type { Big } from "./big.ts";
export type Small = "b1" | "b2";
export type Half = "b1" | "b2" | "b3";
export type Use = readonly Big[];
`,
    },
    expected: [
      'src/small.ts:2 hand-written-names The names "b1" | "b2" are listed by hand, but they are a part of "b1" | "b2" | "b3" at src/small.ts:3. Name that list once and select from it with Extract or Exclude.',
      'src/small.ts:3 hand-written-names The names "b1" | "b2" | "b3" are listed by hand, but they are a part of "b1" | "b2" | "b3" | "b4" | "b5" at src/big.ts:1. Name that list once and select from it with Extract or Exclude.',
    ],
  },
  {
    name: "the packages of the workspace, whatever their other fields hold",
    files: {
      "packages/a/package.json": '\uFEFF{"name":"@x/a"}',
      "packages/b/package.json": '{"name":"@x/b"}',
      "packages/c/package.json": '{"name":"@x/c","version":3}',
      "src/p.ts": `export const P = ["@x/a", "@x/b"] as const;
export const Q = ["@x/c", "@x/b"] as const;
`,
    },
    expected: [
      'src/p.ts:1 hand-written-names The names "@x/a" | "@x/b" are listed by hand, but "@x/a" | "@x/b" are workspace packages. Derive them from the workspace manifests or from a property that each package declares.',
      'src/p.ts:2 hand-written-names The names "@x/b" | "@x/c" are listed by hand, but "@x/b" | "@x/c" are workspace packages. Derive them from the workspace manifests or from a property that each package declares.',
    ],
  },
  {
    name: "the entries of the repository root",
    files: {
      "one.txt": "",
      "two.txt": "",
      "src/p.ts": `export const P = ["../one.txt", "../two.txt"] as const;
`,
    },
    expected: [
      'src/p.ts:1 hand-written-names The names "../one.txt" | "../two.txt" are listed by hand, but they enumerate the entries of the repository root. Find them with a glob or derive them from the declaration that names them.',
    ],
  },
  {
    name: "names in tests and patterns of files",
    files: {
      "docs/b.md": "",
      "docs/c.md": "",
      "src/one.ts": `export type One = "n-a" | "n-b";
`,
      "src/a.test.ts": `export const a = "n-a";
export const list = ["docs/b.md", "docs/c.md"] as const;
`,
      "src/b.test.ts": `export const b = "n-b";
`,
      "src/p.ts": `export const P = ["docs/*.md", "docs/b.md"] as const;
`,
    },
    expected: [],
  },
  {
    name: "types of the language, not of the repository",
    files: {
      "src/p.ts": `declare global { interface OwnOne {} interface OwnTwo {} }
declare function x(names: readonly string[]): void;
x(["OwnOne", "OwnTwo"]);
x(["Promise", "Map"]);
`,
    },
    expected: [
      'src/p.ts:4 hand-written-names The names "Promise" | "Map" are listed by hand, but "Promise" | "Map" are types that the language or a package declares. Let the code that reads this list decide by where each type is declared, so that a new type does not mean a new entry.',
    ],
  },
  {
    name: "names with a space",
    files: {
      "src/one.ts": `export type One = "two words" | "more words";
`,
      "src/a.ts": `export const a = "two words";
`,
      "src/b.ts": `export const b = "more words";
`,
    },
    expected: [],
  },
];
/** @hime5 hime5.test.judgement.concept-tag-cases */
export const CONCEPT_TAG_CASES: readonly JudgementCase[] = [
  {
    name: "declarations that a contract already names",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/use.ts": `import type { OrderStatus } from "./status.ts";
export type Counts = Record<OrderStatus, number>;
export const EPOCH: Date = new Date(0);
/** @hime5 order.record */
export interface OrderRecord { readonly id: string; readonly status: OrderStatus }
export type RecordKey = keyof OrderRecord;
export type Ids = (Pick<OrderRecord, "id">);
export type Box<T> = { readonly value: T; readonly at: number };
export type Value = Pick<Box<number>, "value">;
export interface Wide extends OrderRecord { readonly extra: string }
export let count = 1;
`,
    },
    expected: [
      "src/use.ts:2 concept-tag",
      "src/use.ts:3 concept-tag",
      "src/use.ts:9 concept-tag",
      "src/use.ts:10 concept-tag",
    ],
  },
  {
    name: "constants computed from an owner",
    files: {
      "src/a.ts": `/** @hime5 order.status */
export const ORDER_STATUSES = ["draft", "published"] as const;
/** @hime5 order.sizes */
export const SIZES = [1, 2, 3] as const;
const keep = <T>(value: T): T => value;
export const SAME = keep(ORDER_STATUSES);
export const MORE = ORDER_STATUSES.concat("draft");
export const PART = [SIZES[1], SIZES[2]] as const;
`,
    },
    expected: ["src/a.ts:6 concept-tag"],
  },
  {
    name: "a file that two tsconfigs read once",
    files: {
      "package.json": '{"name":"root"}',
      "tsconfig.json":
        '{"compilerOptions":{"strict":true,"module":"nodenext","moduleResolution":"nodenext","target":"esnext","noEmit":true,"skipLibCheck":true},"include":["shared"]}',
      "packages/a/package.json": '{"name":"@x/a"}',
      "packages/a/tsconfig.json":
        '{"compilerOptions":{"strict":true,"module":"nodenext","moduleResolution":"nodenext","target":"esnext","noEmit":true,"skipLibCheck":true},"include":["src","../../shared"]}',
      "shared/one.ts": `export type One = "x1" | "x2";
/** @hime5 s.keys */
export const L = ["y1", "y2"] as const;
`,
      "packages/a/src/a.ts": `export const a = "x1";
`,
    },
    expected: ["packages/a/src/a.ts:1 concept-tag", "shared/one.ts:1 concept-tag"],
  },
  {
    name: "two rules at one place in a fixed order",
    files: {
      "src/a.ts": `export type Kind = "p1" | "p2";
`,
      "src/b.ts": `export type Kind = "p1" | "p2";
export const b = "p1";
`,
      "src/c.ts": `export const c = "p2";
`,
    },
    expected: [
      "src/a.ts:1 duplicate-value-set",
      "src/a.ts:1 hand-written-names",
      "src/b.ts:1 duplicate-value-set",
      "src/b.ts:2 concept-tag",
      "src/c.ts:1 concept-tag",
    ],
  },
  {
    name: "a concept that only the local file registers twice",
    files: {
      "node_modules/sorter/package.json": '{"name":"sorter","types":"./index.d.ts"}',
      "node_modules/sorter/index.d.ts": `/** @hime5 up.kinds */
export declare const KINDS: readonly ["k1", "k2"];
/** @hime5 up.kinds */
export declare const MORE: readonly ["k3", "k4"];
`,
      "src/a.ts": `import type {} from "sorter";
/** @hime5 up.kinds */
export const MINE = ["m1", "m2"] as const;
`,
    },
    expected: ["src/a.ts:3 owner-annotation"],
  },
  {
    name: "a type and a value of the same name",
    files: {
      "src/a.ts": `/** @hime5 a.mode-values */
export const Mode = ["m1", "m2"] as const;
/** @hime5 a.mode */
export interface Mode { readonly one: string; readonly two: string }
`,
      "src/b.ts": `export type Copy = "m1" | "m2";
`,
    },
    expected: ["src/b.ts:1 owner-value-set"],
  },
  {
    name: "a declaration that names two concepts",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/a.ts": `/**
 * @hime5 a.odd
 * @hime5 a.two
 */
export const ODD = ["o1", "o2"] as const;
`,
    },
    expected: ["src/a.ts:5 concept-tag"],
  },
];
/** @hime5 hime5.test.judgement.edit-cases */
export const EDIT_CASES: readonly TextCase[] = [
  {
    name: "tags that derived constants do not need",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/use.ts": `import { ORDER_STATUSES } from "./status.ts";
/** @hime5 use.one */
export const ONE = ORDER_STATUSES;
/**
 * The second.
 * @hime5 use.two
 */
export const TWO = ORDER_STATUSES;
/**
 * @hime5 use.four - The fourth
 */
export const FOUR = ORDER_STATUSES;
/**
 * The list.
 * @hime5 use.five
 * @hime5 use.six
 */
export const FIVE = ORDER_STATUSES;
/** @hime5 use.seven */ // note
export const SEVEN = ORDER_STATUSES;
/**
 * @internal
 * @hime5 use.eight */
export const EIGHT = ORDER_STATUSES;
`,
    },
    expected: {
      "src/use.ts": `import { ORDER_STATUSES } from "./status.ts";
export const ONE = ORDER_STATUSES;
/**
 * The second.
 */
export const TWO = ORDER_STATUSES;
/**
 * @hime5 use.four - The fourth
 */
export const FOUR = ORDER_STATUSES;
/**
 * The list.
 * @hime5 use.five
 * @hime5 use.six
 */
export const FIVE = ORDER_STATUSES;
/** @hime5 use.seven */ // note
export const SEVEN = ORDER_STATUSES;
/**
 * @internal
 */
export const EIGHT = ORDER_STATUSES;
`,
    },
  },
  {
    name: "a tag beside other comments and other tags",
    files: {
      "src/owner.ts": `/** @hime5 owner.size */
export const OWNER = ["a", "b"] as const;
`,
      "src/a.ts": `import { OWNER } from "./owner.ts"; // tail
/** @hime5 x.a */
export const A = OWNER;
/*
 * @hime5 old.id
 */
/** @hime5 x.b */
export const B = OWNER;
/**
 * Was \`a * @hime5 x.c\` once.
 * @hime5 x.c
 */
export const C = OWNER;
/** @hime5 x.d
 * @internal
 */
export const D = OWNER;
/** @internal
  @hime5 x.e */
export const E = OWNER;
/**
 *  @hime5  x.f
 * @internal */
export const F = OWNER;
/**
@hime5 x.g
@internal
*/
export const G = OWNER;
`,
    },
    expected: {
      "src/a.ts": `import { OWNER } from "./owner.ts"; // tail
export const A = OWNER;
/*
 * @hime5 old.id
 */
export const B = OWNER;
/**
 * Was \`a * @hime5 x.c\` once.
 */
export const C = OWNER;
/**
 * @internal
 */
export const D = OWNER;
/** @internal
 */
export const E = OWNER;
/**
 * @internal */
export const F = OWNER;
/**
@internal
*/
export const G = OWNER;
`,
    },
  },
];
/** @hime5 hime5.test.judgement.tag-cases */
export const TAG_CASES: readonly TextCase[] = [
  {
    name: "the text around each declaration",
    files: {
      "src/a.ts": `export const A = "日本語 😀";
export const B = "é";
/** The one. */
export const C = 3;
/** */
export const D = 4;
;export const E = 5;
/** One line.
    the rest. */
export const F = 6;
`,
    },
    expected: {
      "src/a.ts": `/** @hime5 fixture.a.a */
export const A = "日本語 😀";
/** @hime5 fixture.a.b */
export const B = "é";
/**
 * The one.
 * @hime5 fixture.a.c
 */
export const C = 3;
/**
 * @hime5 fixture.a.d
 */
export const D = 4;
;
/** @hime5 fixture.a.e */
export const E = 5;
/** One line.
    the rest.
 * @hime5 fixture.a.f
 */
export const F = 6;
`,
    },
  },
  {
    name: "an existing block of one line or of several",
    files: {
      "src/flags.ts": `/** @internal */
export const DEBUG_FLAG = true;
/**
 * Shared retry limit.
 * @internal
 */
export const RETRY_LIMIT = 5;
/**
 * @stability experimental */
export interface Options {
  readonly verbose: boolean;
}
`,
    },
    expected: {
      "src/flags.ts": `/**
 * @internal
 * @hime5 fixture.flags.debug-flag
 */
export const DEBUG_FLAG = true;
/**
 * Shared retry limit.
 * @internal
 * @hime5 fixture.flags.retry-limit
 */
export const RETRY_LIMIT = 5;
/**
 * @stability experimental
 * @hime5 fixture.flags.options
 */
export interface Options {
  readonly verbose: boolean;
}
`,
    },
  },
  {
    name: "ids built from the package, the path of the file in it and the name",
    files: {
      "package.json": '{"name":"root"}',
      "tsconfig.json": '{"files":[]}',
      "packages/a/package.json": '{"name":"@x/part"}',
      "packages/a/tsconfig.json": TSCONFIG,
      "packages/a/src/deep/a.ts": `export const MAX_RETRY_COUNT = 1;
export type HTTPRetryMode = { readonly mode: string };
`,
      "packages/a/src/limits/index.ts": `export const pageLimit = 20;
`,
    },
    expected: {
      "packages/a/src/deep/a.ts": `/** @hime5 part.deep.a.max-retry-count */
export const MAX_RETRY_COUNT = 1;
/** @hime5 part.deep.a.http-retry-mode */
export type HTTPRetryMode = { readonly mode: string };
`,
      "packages/a/src/limits/index.ts": `/** @hime5 part.limits.page-limit */
export const pageLimit = 20;
`,
    },
  },
  {
    name: "the line breaks of the file",
    files: {
      "src/windows.ts": "export const LIMIT = 3;\r\nexport const WIDTH = 4;\r\n",
    },
    expected: {
      "src/windows.ts":
        "/** @hime5 fixture.windows.limit */\r\nexport const LIMIT = 3;\r\n/** @hime5 fixture.windows.width */\r\nexport const WIDTH = 4;\r\n",
    },
  },
  {
    name: "no declaration that needs a decision, no copy and no generated file",
    files: {
      ".gitattributes": `src/made.ts linguist-generated
`,
      "src/status.ts": ORDER_STATUS,
      "src/made.ts": `export const MADE = 1;
`,
      "src/a.ts": `export const LEFT = 1, RIGHT = 2;
export const _ = 3;
/** @internal */ /** y */ export const G = 4;
export const COPY = ["draft", "published", "archived"] as const;
`,
    },
    expected: {
      "src/made.ts": `export const MADE = 1;
`,
      "src/a.ts": `export const LEFT = 1, RIGHT = 2;
export const _ = 3;
/** @internal */ /** y */ export const G = 4;
export const COPY = ["draft", "published", "archived"] as const;
`,
    },
  },
  {
    name: "no id that the repository, a dependency or an earlier tag defines",
    files: {
      "node_modules/sorter/package.json": '{"name":"sorter","types":"./index.d.ts"}',
      "node_modules/sorter/index.d.ts": `/** @hime5 fixture.a.upstream */
export declare const UPSTREAM: readonly ["open", "closed"];
`,
      "src/a.ts": `import type {} from "sorter";
export const upstream = 1;
export const pageSize = 10;
export const PAGE_SIZE = 20;
/** @hime5 fixture.a.limit */
export const OTHER_LIMIT = 1;
export const LIMIT = 2;
`,
    },
    expected: {
      "src/a.ts": `import type {} from "sorter";
export const upstream = 1;
/** @hime5 fixture.a.page-size */
export const pageSize = 10;
export const PAGE_SIZE = 20;
/** @hime5 fixture.a.limit */
export const OTHER_LIMIT = 1;
export const LIMIT = 2;
`,
    },
  },
  {
    name: "no tag into a comment that is no JSDoc or that reads a tag as text",
    files: {
      "src/a.ts": `export const q = (): number => 1; // tail
/* istanbul ignore next */ /** doc */
export const A = 1;
/**
 * Runs:
 * \`\`\`ts
 * go()
 */
export const B = 2;
/** {@link foo */
export const C = 3;
/** \`\`\`ts */
export const D = 4;
`,
    },
    expected: {
      "src/a.ts": `export const q = (): number => 1; // tail
/* istanbul ignore next */ /**
 * doc
 * @hime5 fixture.a.a
 */
export const A = 1;
/**
 * Runs:
 * \`\`\`ts
 * go()
 */
export const B = 2;
/** {@link foo */
export const C = 3;
/** \`\`\`ts */
export const D = 4;
`,
    },
  },
];
/** @hime5 hime5.test.judgement.report-cases */
export const REPORT_CASES: readonly OutputCase[] = [
  {
    name: "similar shapes, equal numbers and literals of an owner",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/shapes.ts": `/** @hime5 a.user */
export interface User { readonly id: string; readonly name: string; readonly mail: string; readonly age: number }
/** @hime5 a.member */
export interface Member { readonly id: string; readonly name: string; readonly mail: string; readonly team: string; }
/** @hime5 a.guest */
export interface Guest { readonly id: string; readonly name: string; readonly mail: string; }
/** @hime5 e.base */
export interface Base { readonly one: string; readonly two: string; readonly three: string; }
/** @hime5 e.more */
export interface More extends Base { readonly four: string; }
/** @hime5 h.ones */
export const ONES = [1, 2, 3] as const;
/** @hime5 h.twos */
export const TWOS = [3, 2, 1] as const;
`,
      "src/loose.ts": `export const label: string = "draft";
export const near: 1 | 2 | 3 | 4 = 2;
`,
      "src/shapes.test.ts": `/** @hime5 t.guest */
export interface TestGuest { readonly id: string; readonly name: string; readonly mail: string; }
`,
    },
    expected: `Similar shapes (1):
- a.guest (src/shapes.ts:6:1), a.member (src/shapes.ts:4:1), a.user (src/shapes.ts:2:1): id: string; mail: string; name: string

Equal value sets (1):
- [1 | 2 | 3]: h.ones (src/shapes.ts:12:14), h.twos (src/shapes.ts:14:14)

Owner literals in non-owner positions (2):
- src/loose.ts:1:30 "draft" (expected string) -> order.status (src/status.ts:2:14)
- src/loose.ts:2:36 2 (expected 1 | 2 | 3 | 4) -> h.ones (src/shapes.ts:12:14), h.twos (src/shapes.ts:14:14)

Values that another declaration holds (0):

Concepts used in more than one role (0):`,
  },
  {
    name: "shapes that share three quarters of their properties",
    files: {
      "src/a.ts": `/** @hime5 a.left */
export interface L1 { readonly p1: string; readonly p2: string; readonly p3: string; readonly p4: string; readonly p5: string; readonly p6: string; readonly p7: string; }
/** @hime5 a.right */
export interface R1 { readonly p1: string; readonly p2: string; readonly p3: string; readonly p4: string; readonly p5: string; readonly p6: string; readonly q1: string; }
/** @hime5 b.left */
export interface L2 { readonly q1: string; readonly q2: string; readonly q3: string; readonly q4: string; }
/** @hime5 b.right */
export interface R2 { readonly q1: string; readonly q2: string; readonly q3: string; readonly z1: string; }
`,
    },
    expected: `Similar shapes (1):
- a.left (src/a.ts:2:1), a.right (src/a.ts:4:1): p1: string; p2: string; p3: string; p4: string; p5: string; p6: string

Equal value sets (0):

Owner literals in non-owner positions (0):

Values that another declaration holds (0):

Concepts used in more than one role (0):`,
  },
  {
    name: "shapes that only a third shape joins",
    files: {
      "src/a.ts": `/** @hime5 a.a */
export interface A { readonly p1: string; readonly p2: string; readonly p3: string; readonly p4: string; }
/** @hime5 a.b */
export interface B { readonly r1: string; readonly r2: string; readonly r3: string; readonly r4: string; }
/** @hime5 a.c */
export interface C { readonly p1: string; readonly p2: string; readonly p3: string; readonly p4: string; readonly r1: string; readonly r2: string; readonly r3: string; readonly r4: string; }
/** @hime5 a.d */
export interface D { readonly p1: string; readonly p2: string; readonly p3: string; readonly p4: string; readonly r1: string; readonly r2: string; readonly r3: string; readonly r4: string; readonly w: string; }
`,
    },
    expected: `Similar shapes (1):
- a.a (src/a.ts:2:1), a.b (src/a.ts:4:1), a.c (src/a.ts:6:1), a.d (src/a.ts:8:1): 

Equal value sets (0):

Owner literals in non-owner positions (0):

Values that another declaration holds (0):

Concepts used in more than one role (0):`,
  },
  {
    name: "the owners of one literal in the order of their ids",
    files: {
      "src/a.ts": `/** @hime5 z.first */
export const Z = ["same", "zed"] as const;
/** @hime5 a.second */
export const A = ["same", "abc"] as const;
export const loose: string = "same";
/** @hime5 b.base */
export const BASE = ["b1", "b2"] as const;
/** @hime5 b.copy */
export const COPY = [...BASE] as const;
`,
    },
    expected: `Similar shapes (0):

Equal value sets (0):

Owner literals in non-owner positions (1):
- src/a.ts:5:30 "same" (expected string) -> a.second (src/a.ts:4:14), z.first (src/a.ts:2:14)

Values that another declaration holds (0):

Concepts used in more than one role (0):`,
  },
  {
    name: "the values that another declaration holds under a concept of its own",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/b.ts": `/** @hime5 mail.status */
export const MAIL = ["draft", "published"] as const;
/** @hime5 mail.kind */
export type Kind = "draft" | "archived";
/** @hime5 mail.all */
export const ALL = ["draft", "published", "archived", "deleted"] as const;
/** @hime5 mail.folder */
export const FOLDER = "drafts-of-mail";
/** @hime5 mail.label */
export const LABEL = "drafts-of-mail";
`,
    },
    expected: `Similar shapes (0):

Equal value sets (0):

Owner literals in non-owner positions (0):

Values that another declaration holds (5):
- mail.status (src/b.ts:2:21): The values "draft" | "published" are owned by mail.all (ALL) at src/b.ts:6, order.status (ORDER_STATUSES) at src/status.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.
- mail.kind (src/b.ts:4:20): The values "archived" | "draft" are owned by mail.all (ALL) at src/b.ts:6, order.status (ORDER_STATUSES) at src/status.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.
- mail.all (src/b.ts:6:20): This set adds "deleted" to mail.status (MAIL) at src/b.ts:2, order.status (ORDER_STATUSES) at src/status.ts:2. Add the values to the owner, or write the wider set as a constant that spreads the owner and has an @hime5 tag of its own, and derive every type from that constant. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.
- mail.label (src/b.ts:10:14): "drafts-of-mail" is already the value of mail.folder (FOLDER) at src/b.ts:8. Import that constant instead of declaring the text again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.
- order.status (src/status.ts:2:31): The values "archived" | "draft" | "published" are owned by mail.all (ALL) at src/b.ts:6. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.

Concepts used in more than one role (0):`,
  },
  {
    name: "constants whose value means something else from use to use",
    files: {
      "src/a.ts": `/** @hime5 a.step */
export const STEP = 1;
/** @hime5 a.page-size */
export const PAGE_SIZE = 20;
/** @hime5 a.quiet */
export const QUIET = 0;
/** @hime5 a.retry-delay */
export const RETRY_DELAY = 5;
/** @hime5 a.mode */
export const MODE = "mode";
`,
      "src/b.ts": `import * as held from "./a.ts";
import { MODE, PAGE_SIZE, QUIET, RETRY_DELAY as delay, STEP } from "./a.ts";

const scaled = (volume: number, pages: number): number => volume * pages;

const waited = (delayMs: number, retryCount: number): number => delayMs + retryCount;

export const second = (rows: readonly number[]): number | undefined => rows[STEP];

export function last(rows: readonly number[]): number {
  return rows.length - (held.STEP as number);
}

export const isFull = (rows: readonly number[]): boolean => rows.length >= PAGE_SIZE;

export const page = { size: PAGE_SIZE, label: MODE, kind: MODE };

export const silence = scaled(QUIET, QUIET);

export const pause = waited(delay, delay);
`,
      "src/b.test.ts": `import { PAGE_SIZE } from "./a.ts";

export const doubled = PAGE_SIZE * 2;
`,
    },
    expected: `Similar shapes (0):

Equal value sets (0):

Owner literals in non-owner positions (0):

Values that another declaration holds (0):

Concepts used in more than one role (2):
- a.quiet (src/a.ts:6:14) 0: call-argument volume (src/b.ts:18:31), call-argument pages (src/b.ts:18:38)
- a.step (src/a.ts:2:14) 1: element-access (src/b.ts:8:77), binary-offset (src/b.ts:11:30)`,
  },
];
