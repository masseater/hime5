import type { JudgementCase } from "./judgement.test.fixture.ts";

/** @hime5 hime5.test.library-owners.sorter-manifest */
const SORTER_MANIFEST = '{"name":"sorter","types":"./index.d.ts"}';

/** @hime5 hime5.test.library-owners.sorter-types */
const SORTER_TYPES = `export type Order = "asc" | "desc";
export declare function sort(order: Order): void;
export declare function move(direction: "up" | "down"): void;
export interface Page { order: Order; limit: number; offset: number; cursor: string }
export interface Contract { paths: any; ids: any; routes: unknown }
export interface Style extends Page {}
export declare function same<T>(left: T, right: T): void;
export type Kind = 0 | 1 | 2 | 100;
`;

/** @hime5 hime5.test.library-owners.sorter-dependent */
const SORTER_DEPENDENT = '{"name":"fixture","dependencies":{"sorter":"1.0.0"}}';

/** @hime5 hime5.test.library-owners.sorter-page-types */
const SORTER_PAGE_TYPES = `export type Order = "asc" | "desc";
export interface Page { order: Order; limit: number; offset: number; cursor: string }
export declare function applyWindow(window: { order: Order; limit: number; offset: number }): void;
`;

/** @hime5 hime5.test.library-owners.upstream-manifest */
const UPSTREAM_MANIFEST = '{"name":"@r_masseater/upstream-pkg","types":"./index.d.ts"}';

/** @hime5 hime5.test.library-owners.upstream-types */
const UPSTREAM_TYPES = `/** @hime5 upstream.status */
export declare const UPSTREAM_STATUSES: readonly ["open", "closed"];
export type UpstreamStatus = (typeof UPSTREAM_STATUSES)[number];
/** @hime5 upstream.record */
export interface UpstreamRecord {
  readonly status: UpstreamStatus;
}
`;

/** @hime5 hime5.test.library-owners.upstream-dependent */
const UPSTREAM_DEPENDENT =
  '{"name":"fixture","dependencies":{"@r_masseater/upstream-pkg":"1.0.0"}}';

/** @hime5 hime5.test.library-owners.upstream-publisher */
const UPSTREAM_PUBLISHER =
  '{"name":"@r_masseater/upstream-pkg","dependencies":{"@r_masseater/upstream-pkg":"1.0.0"}}';

/** @hime5 hime5.test.library-owners.bundler-tsconfig */
const BUNDLER_TSCONFIG =
  '{"compilerOptions":{"module":"preserve","moduleResolution":"bundler","noEmit":true,"types":[]},"include":["src"]}';

/** @hime5 hime5.test.library-owners.library-rule-cases */
export const LIBRARY_RULE_CASES: readonly JudgementCase[] = [
  {
    name: "reports sets that restate a type of a library the file imports",
    files: {
      "node_modules/sorter/package.json": SORTER_MANIFEST,
      "node_modules/sorter/index.d.ts": SORTER_TYPES,
      "node_modules/billing/package.json": '{"name":"billing","types":"./index.d.ts"}',
      "node_modules/billing/index.d.ts": `declare class Billing {}
declare namespace Billing {
  namespace Invoice {
    type CollectionMethod = "charge_automatically" | "send_invoice";
  }
}
export = Billing;
`,
      "package.json": '{"name":"fixture","dependencies":{"sorter":"1.0.0","billing":"1.0.0"}}',
      "src/a.ts": `import type { Order } from "sorter";
import type Billing from "billing";
export type Direction = "desc" | "asc";
export type Method = "charge_automatically" | "send_invoice";
export type Used = [Order, Billing];
`,
      "src/b.ts": `export type Sorting = "asc" | "desc";
`,
    },
    expected: ["src/a.ts:3 library-value-set", "src/a.ts:4 library-value-set"],
  },
  {
    name: "names the library slot a set flows into, even an inline parameter type",
    files: {
      "node_modules/sorter/package.json": SORTER_MANIFEST,
      "node_modules/sorter/index.d.ts": SORTER_TYPES,
      "package.json": SORTER_DEPENDENT,
      "src/a.ts": `import { move } from "sorter";
type Step = "up" | "down";
export const go = (step: Step): void => move(step);
`,
    },
    expected: ["src/a.ts:2 library-value-set"],
  },
  {
    name: "accepts sets derived from the library type and literals passed to it",
    files: {
      "node_modules/sorter/package.json": SORTER_MANIFEST,
      "node_modules/sorter/index.d.ts": SORTER_TYPES,
      "package.json": SORTER_DEPENDENT,
      "src/a.ts": `import { sort, type Order } from "sorter";
export type Ascending = Extract<Order, "asc">;
sort("asc");
`,
    },
    expected: [],
  },
  {
    name: "reports object shapes copied from a library type",
    files: {
      "node_modules/sorter/package.json": SORTER_MANIFEST,
      "node_modules/sorter/index.d.ts": SORTER_TYPES,
      "package.json": SORTER_DEPENDENT,
      "src/a.ts": `import type { Order, Page } from "sorter";
export interface Copied { order: Order; limit: number; offset: number; cursor: string }
export type Picked = { order: Order; limit: number; offset: number };
export type Derived = Pick<Page, "order" | "limit" | "offset">;
export interface Own { order: Order; limit: number; total: number }
type Variables = Readonly<Record<\`--\${string}\`, string>>;
declare module "sorter" {
  interface Style extends Partial<Variables> {}
}
`,
    },
    expected: ["src/a.ts:2 library-shape", "src/a.ts:3 library-shape"],
  },
  {
    name: "accepts schemas tied to a library type",
    files: {
      "node_modules/sorter/package.json": SORTER_MANIFEST,
      "node_modules/sorter/index.d.ts": SORTER_TYPES,
      "package.json": SORTER_DEPENDENT,
      "src/a.ts": `import type { Order, Page } from "sorter";
interface Decoder<T> { readonly Type: T }
declare function struct<T>(fields: T): Decoder<T>;
declare const order: Order;
declare const count: number;
declare const text: string;
export const Copied = struct({ order, limit: count, offset: count, cursor: text });
export const Tied = struct({ order, limit: count, offset: count }) satisfies Decoder<
  Pick<Page, "order" | "limit" | "offset">
>;
export const Annotated: Decoder<Page> = struct({
  order,
  limit: count,
  offset: count,
  cursor: text,
});
`,
    },
    expected: ["src/a.ts:7 library-shape"],
  },
  {
    name: "accepts key selections and implementations of loose library contracts",
    files: {
      "node_modules/sorter/package.json": SORTER_MANIFEST,
      "node_modules/sorter/index.d.ts": SORTER_TYPES,
      "package.json": SORTER_DEPENDENT,
      "src/a.ts": `import type { Page } from "sorter";
interface Entry { slug: string; category: string; title: string }
export type Key = Pick<Entry, "slug" | "category">;
export type Window = Omit<Page, "order" | "cursor">;
`,
      "src/b.ts": `import type { Entry } from "./c.ts";
export type Key = Pick<Entry, "slug" | "category">;
export interface Routes { paths: "/" | "/feed"; ids: "root" | "feed"; routes: string }
`,
      "src/c.ts": `export interface Entry { slug: string; category: string; title: string }
`,
    },
    expected: [],
  },
  {
    name: "ignores generic library slots and numeric coincidences",
    files: {
      "node_modules/sorter/package.json": SORTER_MANIFEST,
      "node_modules/sorter/index.d.ts": SORTER_TYPES,
      "package.json": SORTER_DEPENDENT,
      "src/a.ts": `import { same } from "sorter";
type State = "open" | "done";
export const check = (state: State): void => same(state, state);
export const SCALE = [0, 100] as const;
`,
    },
    expected: [],
  },
  {
    name: "accepts names typed with the list",
    files: {
      "src/checks/alpha.ts": `import type { RuleName } from "../rule-name.ts";
export const RULE: RuleName = "alpha-check";
`,
      "src/checks/beta.ts": `import type { RuleName } from "../rule-name.ts";
export const RULE: RuleName = "beta-check";
`,
      "src/rule-name.ts": `export type RuleName = "alpha-check" | "beta-check";
`,
    },
    expected: [],
  },
  {
    name: "ignores names used inside functions",
    files: {
      "src/alpha.ts": `export const pick = () => ({ effort: "low" });
`,
      "src/beta.ts": `export const other = () => ({ level: "high" });
`,
      "src/priority.ts": `export type Priority = "high" | "low";
`,
    },
    expected: [],
  },
  {
    name: "ignores names inside data records",
    files: {
      "src/alpha.ts": `export const ITEMS = [{ effort: "low" }, { effort: "mid" }];
`,
      "src/beta.ts": `export const ROWS = [{ level: "high" }];
`,
      "src/priority.ts": `export type Priority = "high" | "low";
`,
    },
    expected: [],
  },
  {
    name: "ignores lists in modules that do not import each other",
    files: {
      "src/query.ts": `export type QueryConfig = "recommended" | "strict" | "flat";
`,
      "src/router.ts": `export type RouterConfig = "recommended" | "flat";
`,
    },
    expected: [],
  },
  {
    name: "accepts a selection from another list",
    files: {
      "src/sort.ts": `export type Direction = "asc" | "desc" | "none";
export type Sorted = Exclude<Direction, "none">;
export type Early = Extract<Direction, "asc" | "desc">;
`,
    },
    expected: [],
  },
  {
    name: "reports lists that enumerate a directory",
    files: {
      "src/apps/one/index.ts": `export const one = 1;
`,
      "src/apps/two/index.ts": `export const two = 2;
`,
      "src/apps.ts": `export const APPS = ["apps/one", "apps/two"] as const;
`,
    },
    expected: ["src/apps.ts:1 hand-written-names"],
  },
  {
    name: "accepts named files among other entries",
    files: {
      "Cargo.toml": `[workspace]
`,
      "mise.toml": `[tools]
`,
      "rustfmt.toml": `edition = 2024
`,
      "taplo.toml": `[formatting]
`,
      "src/inputs.ts": `export const INPUTS = ["Cargo.toml", "mise.toml"] as const;
`,
    },
    expected: [],
  },
  {
    name: "reports types a package declares",
    files: {
      "node_modules/markup/package.json": '{"name":"markup","types":"./index.d.ts"}',
      "node_modules/markup/index.d.ts": `export interface AnyNode { kind: string }
export interface Fragment<Child> { children: Child[] }
export declare function parse(text: string): AnyNode;
`,
      "package.json": '{"name":"fixture","dependencies":{"markup":"1.0.0"}}',
      "src/skipped.ts": `export const SKIPPED = [{ reason: "markup", types: ["AnyNode", "Fragment"] }];
`,
    },
    expected: ["src/skipped.ts:1 hand-written-names"],
  },
  {
    name: "accepts shapes that another package augments into a library type",
    files: {
      "node_modules/sorter/package.json": SORTER_MANIFEST,
      "node_modules/sorter/index.d.ts": `export interface Page { limit: number; offset: number }
`,
      "node_modules/sections/package.json": '{"name":"sections","types":"./index.d.ts"}',
      "node_modules/sections/index.d.ts": `export interface Sections { alpha?: string; beta?: number; gamma?: boolean }
declare module "sorter" {
  interface Page extends Sections {}
}
`,
      "package.json": SORTER_DEPENDENT,
      "src/a.ts": `import type { Page } from "sorter";
import type {} from "sections";
export interface Sections { alpha?: string; beta?: number; gamma?: boolean }
export type Paged = readonly Page[];
`,
    },
    expected: [],
  },
  {
    name: "accepts tags of the types a package declares",
    files: {
      "node_modules/tree/package.json": '{"name":"tree","types":"./index.d.ts"}',
      "node_modules/tree/index.d.ts": `export interface Leaf { type: "Leaf" }
export interface Branch { type: "Branch"; children: Leaf[] }
export type Flow = "Stream" | "Batch";
export interface Stream { size: number }
export interface Batch { size: number }
`,
      "package.json": '{"name":"fixture","dependencies":{"tree":"1.0.0"}}',
      "src/kinds.ts": `export const KINDS = ["Leaf", "Branch"];
export const FLOWS: readonly string[] = ["Stream", "Batch"];
`,
    },
    expected: [],
  },
  {
    name: "reports a list that is half outside types",
    files: {
      "src/handles.ts": `export const HANDLES: readonly string[] = ["HTMLElement", "Worker", "Gadget", "Widget"];
`,
    },
    expected: ["src/handles.ts:1 hand-written-names"],
  },
  {
    name: "accepts names that no type declares",
    files: {
      "src/levels.ts": `export const LEVELS = ["Gentle", "Harsh", "parse"] as const;
export const MIXED = ["HTMLElement", "gadget", "widget"] as const;
`,
    },
    expected: [],
  },
  {
    name: "accepts a list that names one type",
    files: {
      "src/mark.ts": `export type Mark = "Text" | "heading" | "quote";
`,
    },
    expected: [],
  },
  {
    name: "reads a library whose export= is a function declaration instead of an alias",
    files: {
      "node_modules/remap/package.json": '{"name":"remap","types":"./index.d.cts"}',
      "node_modules/remap/index.d.cts": `export = function remap(mode: "loose" | "strict"): void;
`,
      "package.json": '{"name":"fixture","dependencies":{"remap":"1.0.0"}}',
      "src/a.ts": `import remap = require("remap");
type Mode = "strict" | "loose";
export const run = (mode: Mode): void => remap(mode);
`,
    },
    expected: ["src/a.ts:2 library-value-set"],
  },
  {
    name: "ignores utility types of the TypeScript lib",
    files: {
      "package.json": '{"name":"fixture","dependencies":{}}',
      "src/a.ts": `export type Reason = "auth" | "quota";
interface Stalled { reason?: Reason }
declare const reason: Reason;
export const take = (value: NonNullable<Stalled["reason"]>): string => value;
take(reason);
`,
    },
    expected: [],
  },
  {
    name: "reports Schema.Struct copying a library shape and local shapes flowing into inline library slots",
    files: {
      "node_modules/sorter/package.json": SORTER_MANIFEST,
      "node_modules/sorter/index.d.ts": SORTER_PAGE_TYPES,
      "package.json": '{"name":"fixture","dependencies":{"effect":"4.0.0","sorter":"1.0.0"}}',
      "src/a.ts": `import { Schema } from "effect";
import { applyWindow, type Order } from "sorter";
export const OrderSchema: Schema.Schema<Order> = Schema.Literals(["asc", "desc"]);
/** @hime5 a.copied-struct */
export const CopiedStruct = Schema.Struct({
  order: OrderSchema,
  limit: Schema.Number,
  offset: Schema.Number,
  cursor: Schema.String,
});
/** @hime5 a.inline-window */
export interface InlineWindow {
  readonly order: Order;
  readonly limit: number;
  readonly offset: number;
}
export const run = (window: InlineWindow): void => applyWindow(window);
`,
    },
    expected: ["src/a.ts:5 library-shape", "src/a.ts:12 library-shape"],
  },
  {
    name: "reports discriminated union object members copying a library shape",
    files: {
      "node_modules/sorter/package.json": SORTER_MANIFEST,
      "node_modules/sorter/index.d.ts": SORTER_PAGE_TYPES,
      "package.json": SORTER_DEPENDENT,
      "src/u.ts": `import type { Order } from "sorter";
export type Action =
  | { readonly kind: "reset" }
  | { readonly order: Order; readonly limit: number; readonly offset: number };
`,
    },
    expected: ["src/u.ts:4 library-shape"],
  },
  {
    name: "reports duplicate concept-id when downstream redefines an upstream .d.ts concept",
    files: {
      "node_modules/@r_masseater/upstream-pkg/package.json": UPSTREAM_MANIFEST,
      "node_modules/@r_masseater/upstream-pkg/index.d.ts": UPSTREAM_TYPES,
      "package.json": UPSTREAM_DEPENDENT,
      "src/local.ts": `/** @hime5 upstream.status */
export const LOCAL_STATUSES = ["pending", "done"] as const;
/** @hime5 upstream.record */
export interface LocalRecord {
  readonly id: string;
}
`,
    },
    expected: ["src/local.ts:2 owner-annotation", "src/local.ts:4 owner-annotation"],
  },
  {
    name: "accepts the published copy of the package that defines the concepts",
    files: {
      "node_modules/@r_masseater/upstream-pkg/package.json": UPSTREAM_MANIFEST,
      "node_modules/@r_masseater/upstream-pkg/index.d.ts": UPSTREAM_TYPES,
      "package.json": UPSTREAM_PUBLISHER,
      "src/local.ts": `/** @hime5 upstream.status */
export const UPSTREAM_STATUSES = ["open", "closed"] as const;
/** @hime5 upstream.record */
export interface UpstreamRecord {
  readonly status: (typeof UPSTREAM_STATUSES)[number];
}
`,
    },
    expected: [],
  },
  {
    name: "accepts the published copy of the package that bundles the workspace defining the concepts",
    files: {
      "node_modules/@r_masseater/upstream-pkg/package.json": UPSTREAM_MANIFEST,
      "node_modules/@r_masseater/upstream-pkg/index.d.ts": UPSTREAM_TYPES,
      "package.json": UPSTREAM_DEPENDENT,
      "libs/public/package.json": '{"name":"@r_masseater/upstream-pkg"}',
      "libs/public/tsconfig.json": BUNDLER_TSCONFIG,
      "libs/public/src/index.ts": `export { UPSTREAM_STATUSES } from "../../bundled/src/status";
`,
      "libs/bundled/package.json": '{"name":"bundled","private":true}',
      "libs/bundled/tsconfig.json": BUNDLER_TSCONFIG,
      "libs/bundled/src/status.ts": `/** @hime5 upstream.status */
export const UPSTREAM_STATUSES = ["open", "closed"] as const;
`,
      "src/main.ts": `export type { UpstreamStatus } from "@r_masseater/upstream-pkg";
`,
    },
    expected: [],
  },
  {
    name: "ignores the owners of a published copy older than the package that defines them",
    files: {
      "node_modules/@r_masseater/upstream-pkg/package.json": UPSTREAM_MANIFEST,
      "node_modules/@r_masseater/upstream-pkg/index.d.ts": UPSTREAM_TYPES,
      "package.json": UPSTREAM_PUBLISHER,
      "src/local.ts": `/** @hime5 upstream.status-by-name */
export const STATUS = { open: "open", closed: "closed", archived: "archived" } as const;
export const UPSTREAM_STATUSES = [STATUS.open, STATUS.closed] as const;
/** @hime5 upstream.record */
export interface UpstreamRecord {
  readonly status: (typeof UPSTREAM_STATUSES)[number];
}
`,
    },
    expected: [],
  },
  {
    name: "enforces owner-value-set and owned-literal against upstream .d.ts owners",
    files: {
      "node_modules/@r_masseater/upstream-pkg/package.json": UPSTREAM_MANIFEST,
      "node_modules/@r_masseater/upstream-pkg/index.d.ts": UPSTREAM_TYPES,
      "package.json": UPSTREAM_DEPENDENT,
      "src/use.ts": `import type { UpstreamStatus } from "@r_masseater/upstream-pkg";
export type Restated = "open" | "closed";
export const isOpen = (status: UpstreamStatus): boolean => status === "open";
`,
    },
    expected: ["src/use.ts:2 owner-value-set", "src/use.ts:3 owned-literal"],
  },
];

/** @hime5 hime5.test.library-owners.palette */
const PALETTE = `/** @hime5 palette.modes */
export declare const MODES: readonly ["light", "dark"];
export interface Page { order: string; limit: number; offset: number; total: number }
export interface Made<T> { readonly Type: T }
export declare function struct<T>(fields: T): Made<T>;
export declare const text: string;
export declare const count: number;
`;

/** @hime5 hime5.test.library-owners.library-message-cases */
export const LIBRARY_MESSAGE_CASES: readonly JudgementCase[] = [
  {
    name: "a package that declares its types for import and for require, read from CommonJS",
    files: {
      "package.json": '{"name":"@acme/shop","dependencies":{"palette":"1"}}',
      "node_modules/palette/package.json":
        '{"name":"palette","version":"1.0.0","exports":{".":{"import":{"types":"./i.d.mts"},"require":{"types":"./i.d.cts"}}}}',
      "node_modules/palette/i.d.mts": PALETTE,
      "node_modules/palette/i.d.cts": PALETTE,
      "src/a.ts": `import { MODES, count, struct, text, type Made, type Page } from "palette";
export type Mode = (typeof MODES)[number];
export type Window = Pick<Page, "order" | "limit" | "offset">;
export const isDark = (mode: Mode): boolean => mode === "dark";
export const Tied = struct({ order: text, limit: count, offset: count }) satisfies Made<Window>;
export type Copied = "light" | "dark";
`,
    },
    expected: [
      'src/a.ts:4 owned-literal "dark" is a value of palette.modes (MODES) at node_modules/palette/i.d.cts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/a.ts:6 owner-value-set The values "dark" | "light" are owned by palette.modes (MODES) at node_modules/palette/i.d.cts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "schemas tied to a library type through a declared type",
    files: {
      "package.json": '{"name":"fixture","dependencies":{"dep":"1.0.0"}}',
      "node_modules/dep/package.json": '{"name":"dep","version":"1.0.0","types":"index.d.ts"}',
      "node_modules/dep/index.d.ts": `export interface Page { order: string; limit: number; offset: number; total: number }
export interface Made<T> { readonly Type: T }
export declare function struct<T>(fields: T): Made<T>;
export declare const text: string;
export declare const count: number;
`,
      "src/a.ts": `import { count, struct, text, type Made, type Page } from "dep";
export type Window = Pick<Page, "order" | "limit" | "offset">;
/** @hime5 a.box */
export type Box = Made<Window>;
/** @hime5 a.row */
export type Row = Pick<Page, "order" | "limit"> & Pick<Page, "offset">;
/** @hime5 a.held */
export interface Held {
  readonly Type: Window;
}
export const Boxed: Box = struct({ order: text, limit: count, offset: count });
export const Satisfied = struct({ order: text, limit: count, offset: count }) satisfies Box;
export const Joined = struct({ order: text, limit: count, offset: count }) satisfies Made<Row>;
export const Member: Held = struct({ order: text, limit: count, offset: count });
/** @hime5 a.copied */
export const Copied = struct({ order: text, limit: count, offset: count });
`,
    },
    expected: [
      "src/a.ts:16 library-shape This shape copies Page from dep. Derive it from the library type, for example with Pick, instead of copying its properties.",
    ],
  },
  {
    name: "parts of a schema tied to a library type",
    files: {
      "package.json": '{"name":"fixture","dependencies":{"dep":"1.0.0"}}',
      "node_modules/dep/package.json": '{"name":"dep","version":"1.0.0","types":"index.d.ts"}',
      "node_modules/dep/index.d.ts": `export type Mode = "light-mode" | "dark-mode" | "auto-mode";
export interface Page { order: string; limit: number; offset: number; total: number }
export interface Made<T> { readonly Type: T; pipe<B>(change: (made: this) => B): B }
export declare function struct<T>(fields: T): Made<T>;
export declare function array<T>(item: Made<T>): Made<readonly T[]>;
export declare function literals<const T extends readonly string[]>(values: T): Made<T[number]>;
export declare const same: <T>(made: Made<T>) => Made<T>;
export declare const text: string;
export declare const count: number;
`,
      "src/a.ts": `import { array, count, literals, same, struct, text, type Made, type Mode, type Page } from "dep";
/** @hime5 a.view */
export interface View {
  readonly mode: Mode;
  readonly zoom: number;
}
/** @hime5 a.wide-view */
export interface WideView extends View {
  readonly width: number;
}
/** @hime5 a.mode-holder */
export interface ModeHolder {
  readonly mode: View["mode"];
  readonly title: string;
}
export type Window = Pick<Page, "order" | "limit" | "offset">;
/** @hime5 a.rows */
export type Rows = readonly Window[];
export const Viewed = struct({
  mode: literals(["light-mode", "dark-mode", "auto-mode"]),
  zoom: count,
}) satisfies Made<View>;
export const Widened = struct({
  mode: literals(["light-mode", "dark-mode", "auto-mode"]),
  zoom: count,
  width: count,
}) satisfies Made<WideView>;
export const Held = struct({
  mode: literals(["light-mode", "dark-mode", "auto-mode"]),
  title: text,
}) satisfies Made<ModeHolder>;
export const Listed = array(struct({ order: text, limit: count, offset: count })) satisfies Made<
  readonly Window[]
>;
export const Piped = struct({ order: text, limit: count, offset: count }).pipe(
  same,
) satisfies Made<Window>;
export const Picked: Made<Rows[number]> = struct({ order: text, limit: count, offset: count });
/** @hime5 a.untied */
export const Untied = array(struct({ order: text, limit: count, offset: count }));
`,
    },
    expected: [
      'src/a.ts:20 duplicate-value-set The values "auto-mode" | "dark-mode" | "light-mode" are also declared at src/a.ts:24, src/a.ts:29. Register one owner with /** @hime5 <concept> */ and derive the others from it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/a.ts:24 duplicate-value-set The values "auto-mode" | "dark-mode" | "light-mode" are also declared at src/a.ts:20, src/a.ts:29. Register one owner with /** @hime5 <concept> */ and derive the others from it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/a.ts:29 duplicate-value-set The values "auto-mode" | "dark-mode" | "light-mode" are also declared at src/a.ts:20, src/a.ts:24. Register one owner with /** @hime5 <concept> */ and derive the others from it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      "src/a.ts:40 library-shape This shape copies Page from dep. Derive it from the library type, for example with Pick, instead of copying its properties.",
    ],
  },
  {
    name: "names the place of an owner in every message",
    files: {
      "src/colors.ts": `/** @hime5 app.colors */
export const COLORS = ["red", "green"] as const;
export type Color = (typeof COLORS)[number];
`,
      "src/use.ts": `import type { Color } from "./colors.ts";
export type Restated = "red" | "green";
export const isRed = (color: Color): boolean => color === "red";
export type Extended = Color | "blue";
/** @hime5 app.colors */
export const OTHER = ["cyan", "pink"] as const;
`,
    },
    expected: [
      'src/use.ts:2 owner-value-set The values "green" | "red" are owned by app.colors (COLORS) at src/colors.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      `src/use.ts:3 owned-literal "red" is a value of app.colors (COLORS) at src/colors.ts:2. Write it through the owner's binding instead of as a literal.`,
      'src/use.ts:4 owner-extension This set adds "blue" to app.colors (COLORS) at src/colors.ts:2. Add the values to the owner, or write the wider set as a constant that spreads the owner and has an @hime5 tag of its own, and derive every type from that constant. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.',
      "src/use.ts:6 owner-annotation The concept app.colors is already defined at src/colors.ts:2.",
    ],
  },
  {
    name: "a schema tied to a mapped or conditional form of a library type",
    files: {
      "package.json": '{"name":"fixture","dependencies":{"dep":"1.0.0"}}',
      "node_modules/dep/package.json": '{"name":"dep","version":"1.0.0","types":"index.d.ts"}',
      "node_modules/dep/index.d.ts": `export interface Options { readonly order: string; readonly limit: number; readonly offset: number }
export interface Made<T> { readonly Type: T }
export declare function struct<T>(fields: T): Made<T>;
export declare const text: string;
export declare const count: number;
`,
      "src/a.ts": `import { count, struct, text, type Made, type Options } from "dep";
type Editable = { -readonly [Name in keyof Options]: Options[Name] };
type Chosen = Options extends { order: string } ? Options : never;
export const Edited = struct({ order: text, limit: count, offset: count }) satisfies Made<Editable>;
export const Picked = struct({ order: text, limit: count, offset: count }) satisfies Made<Chosen>;
export const Copied = struct({ order: text, limit: count, offset: count });
`,
    },
    expected: [
      "src/a.ts:2 concept-tag Editable is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      "src/a.ts:3 concept-tag Chosen is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      "src/a.ts:6 library-shape This shape copies Options from dep. Use the library type instead of copying it.",
    ],
  },
];

/** @hime5 hime5.test.library-owners.two-copies */
export const TWO_COPIES = {
  "node_modules/palette/package.json": '{"name":"palette","version":"1.0.0","types":"index.d.ts"}',
  "node_modules/palette/index.d.ts": `export { COLORS } from "./colors/index";
`,
  "node_modules/palette/colors/package.json":
    '{"name":"palette-colors","version":"1.0.0","types":"index.d.ts"}',
  "node_modules/palette/colors/index.d.ts": `/** @hime5 palette.colors */
export declare const COLORS: readonly ["red", "green"];
`,
  "node_modules/painter/node_modules/palette/package.json":
    '{"name":"palette","version":"1.0.0","types":"index.d.ts"}',
  "node_modules/painter/node_modules/palette/index.d.ts": `export { COLORS } from "./colors/index";
`,
  "node_modules/painter/node_modules/palette/colors/package.json":
    '{"name":"palette-colors","version":"1.0.0","types":"index.d.ts"}',
  "node_modules/painter/node_modules/palette/colors/index.d.ts": `/** @hime5 palette.colors */
export declare const COLORS: readonly ["red", "green"];
`,
  "node_modules/painter/package.json": '{"name":"painter","version":"1.0.0","types":"index.d.ts"}',
  "node_modules/painter/index.d.ts": `import type { COLORS } from "palette/colors"; export type Paint = typeof COLORS;
`,
  "package.json": '{"name":"fixture","dependencies":{"palette":"1.0.0","painter":"1.0.0"}}',
  "tsconfig.json":
    '{"compilerOptions":{"module":"preserve","moduleResolution":"bundler","noEmit":true,"types":[]},"include":["src"]}',
  "src/main.ts": `export type { COLORS } from "palette/colors";
export type { COLORS as SAME } from "palette";
export type { Paint } from "painter";
/** @hime5 fixture.limit */
export const LIMIT = 1;
`,
};
