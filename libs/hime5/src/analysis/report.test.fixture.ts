/** @hime5 hime5.test.report.output-case */
export interface OutputCase {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  readonly expected: string;
}

/** @hime5 hime5.test.report.tsconfig */
const TSCONFIG =
  '{"compilerOptions":{"strict":true,"module":"nodenext","moduleResolution":"nodenext","target":"esnext","noEmit":true,"skipLibCheck":true},"include":["src"]}';

/** @hime5 hime5.test.report.order-status */
const ORDER_STATUS = `/** @hime5 order.status */
export const ORDER_STATUSES = ["draft", "published", "archived"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
`;

/** @hime5 hime5.test.report.positions */
const POSITIONS = `export const plain = (label: string): string => label;
plain("dark");
export const maybe = (label?: string | number): unknown => label;
maybe("dark");
export const isDark = <Label extends string>(label: Label): boolean =>
  label === "dark";
export const paint = (shade: "dark" | "pale" | undefined): unknown => shade;
paint("dark");
export const only = (shade: "dark"): unknown => shade;
only("dark");
plain("");
plain("0");
`;

/** @hime5 hime5.test.report.theme-modes */
const THEME_MODES = `/** @hime5 theme.modes */
export const MODES = ["light", "dark", "", "0"] as const;
`;

/** @hime5 hime5.test.report.report-cases */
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
    name: "a literal behind a const assertion only once, and a file that it cannot read",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/use.ts": `import type { OrderStatus } from "./status.ts";
declare const status: OrderStatus;
export const isDraft = (): boolean => status === ("draft" as const);
export const loose: string = "draft" as const;
`,
      "src/broken.ts": `export const x = [;`,
    },
    expected: `Similar shapes (0):

Equal value sets (0):

Owner literals in non-owner positions (1):
- src/use.ts:4:30 "draft" (expected string) -> order.status (src/status.ts:2:14)

Values that another declaration holds (0):

Concepts used in more than one role (0):

Files that cannot be read (1):
- src/broken.ts:1 does not parse: Expression or comma expected.`,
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
    name: "a concept whose values a dependency also holds",
    files: {
      "package.json": '{"name":"fixture","dependencies":{"dep":"1.0.0"}}',
      "node_modules/dep/package.json": '{"name":"dep","types":"./index.d.ts"}',
      "node_modules/dep/index.d.ts": `/** @hime5 dep.speeds */
export declare const SPEEDS: readonly ["fast", "slow"];
`,
      "src/a.ts": `import { SPEEDS } from "dep";
export const speeds = (): readonly string[] => SPEEDS;
/** @hime5 a.paces */
export const PACES = ["fast", "slow"] as const;
/** @hime5 a.gears */
export type Gear = ReadonlySet<"fast" | "slow">;
`,
    },
    expected: `Similar shapes (0):

Equal value sets (1):
- ["fast" | "slow"]: a.gears (src/a.ts:6:1), a.paces (src/a.ts:4:14)

Owner literals in non-owner positions (0):

Values that another declaration holds (2):
- a.paces (src/a.ts:4:22): The values "fast" | "slow" are owned by dep.speeds (SPEEDS) at node_modules/dep/index.d.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.
- a.gears (src/a.ts:6:32): The values "fast" | "slow" are owned by dep.speeds (SPEEDS) at node_modules/dep/index.d.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.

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

Values that another declaration holds (6):
- mail.status (src/b.ts:2:21): The values "draft" | "published" are owned by mail.all (ALL) at src/b.ts:6, order.status (ORDER_STATUSES) at src/status.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.
- mail.kind (src/b.ts:4:20): The values "archived" | "draft" are owned by mail.all (ALL) at src/b.ts:6, order.status (ORDER_STATUSES) at src/status.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.
- mail.all (src/b.ts:6:20): This set adds "deleted" to mail.status (MAIL) at src/b.ts:2, order.status (ORDER_STATUSES) at src/status.ts:2. Add the values to the owner, or write the wider set as a constant that spreads the owner and has an @hime5 tag of its own, and derive every type from that constant. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.
- mail.label (src/b.ts:10:14): "drafts-of-mail" is already the value of mail.folder (FOLDER) at src/b.ts:8. Import that constant instead of declaring the text again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.
- order.status (src/status.ts:2:31): This set adds "archived" to mail.status (MAIL) at src/b.ts:2. Add the values to the owner, or write the wider set as a constant that spreads the owner and has an @hime5 tag of its own, and derive every type from that constant. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.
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
  {
    name: "a literal only where its position takes every value of an owner that its package can import",
    files: {
      "package.json": '{"name":"root"}',
      "packages/theme/package.json": '{"name":"theme"}',
      "packages/theme/tsconfig.json": TSCONFIG,
      "packages/theme/src/modes.ts": THEME_MODES,
      "packages/theme/src/positions.ts": POSITIONS,
      "packages/shop/package.json": '{"name":"shop","devDependencies":{"theme":"workspace:*"}}',
      "packages/shop/tsconfig.json": TSCONFIG,
      "packages/shop/src/positions.ts": POSITIONS,
      "packages/apart/package.json": '{"name":"apart"}',
      "packages/apart/tsconfig.json": TSCONFIG,
      "packages/apart/src/positions.ts": POSITIONS,
    },
    expected: `Similar shapes (0):

Equal value sets (0):

Owner literals in non-owner positions (6):
- packages/shop/src/positions.ts:2:7 "dark" (expected string) -> theme.modes (packages/theme/src/modes.ts:2:14)
- packages/shop/src/positions.ts:4:7 "dark" (expected string | number | undefined) -> theme.modes (packages/theme/src/modes.ts:2:14)
- packages/shop/src/positions.ts:6:13 "dark" (expected Label) -> theme.modes (packages/theme/src/modes.ts:2:14)
- packages/theme/src/positions.ts:2:7 "dark" (expected string) -> theme.modes (packages/theme/src/modes.ts:2:14)
- packages/theme/src/positions.ts:4:7 "dark" (expected string | number | undefined) -> theme.modes (packages/theme/src/modes.ts:2:14)
- packages/theme/src/positions.ts:6:13 "dark" (expected Label) -> theme.modes (packages/theme/src/modes.ts:2:14)

Values that another declaration holds (0):

Concepts used in more than one role (0):`,
  },
  {
    name: "the shape of a schema beside an interface, and equal texts under two concepts",
    files: {
      "package.json": '{"name":"fixture","dependencies":{"effect":"4.0.0"}}',
      "src/domain.ts": `import { Schema } from "effect";
/** @hime5 app.theme-modes */
export const THEME_MODES = ["light", "dark"] as const;
/** @hime5 print.paper-modes */
export const PAPER_MODES = ["dark", "light"] as const;
/** @hime5 app.order-record */
export interface OrderRecord { readonly id: string; readonly title: string; readonly total: number; }
/** @hime5 billing.invoice-schema */
export const InvoiceSchema = Schema.Struct({ id: Schema.String, title: Schema.String, total: Schema.Number });
`,
      "src/usage.test.ts": `export const plain = (label: string): string => label;
plain("light");
`,
    },
    expected: `Similar shapes (1):
- app.order-record (src/domain.ts:7:1), billing.invoice-schema (src/domain.ts:9:14): id: string; title: string; total: number

Equal value sets (1):
- ["dark" | "light"]: app.theme-modes (src/domain.ts:3:14), print.paper-modes (src/domain.ts:5:14)

Owner literals in non-owner positions (0):

Values that another declaration holds (0):

Concepts used in more than one role (0):`,
  },
  {
    name: "texts of constants that a list is built from",
    files: {
      "src/rules.ts": `/** @hime5 a.alpha-rule */
export const ALPHA = "alpha-check";
/** @hime5 a.beta-rule */
export const BETA = "beta-check";
/** @hime5 a.rule-names */
export const RULES = [ALPHA, BETA] as const;
/** @hime5 a.title */
export const TITLE = "alpha-check";
`,
    },
    expected: `Similar shapes (0):

Equal value sets (0):

Owner literals in non-owner positions (1):
- src/rules.ts:8:22 "alpha-check" (expected string) -> a.rule-names (src/rules.ts:6:14)

Values that another declaration holds (1):
- a.title (src/rules.ts:8:14): "alpha-check" is already the value of a.alpha-rule (ALPHA) at src/rules.ts:2. Import that constant instead of declaring the text again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.

Concepts used in more than one role (0):`,
  },
  {
    name: "values of an owner that its package does not export",
    files: {
      "node_modules/up/package.json": '{"name":"up","version":"1.0.0","types":"index.d.ts"}',
      "node_modules/up/index.d.ts": `/** @hime5 up.status */
declare const STATUSES: readonly ["open", "closed"];
export declare function marked(status: (typeof STATUSES)[number]): void;
export {};
`,
      "src/a.ts": `import { marked } from "up";
export const isOpen = (status: string): boolean => status === "open";
export const close = (): void => marked("closed");
`,
    },
    expected: `Similar shapes (0):

Equal value sets (0):

Owner literals in non-owner positions (0):

Values that another declaration holds (0):

Concepts used in more than one role (0):`,
  },
  {
    name: "objects that name their properties after constants",
    files: {
      "src/a.ts": `/** @hime5 a.read */
export const READ = "read";
/** @hime5 a.write */
export const WRITE = "write";
/** @hime5 a.kinds */
export const KINDS = { READ, WRITE } as const;
`,
    },
    expected: `Similar shapes (0):

Equal value sets (0):

Owner literals in non-owner positions (0):

Values that another declaration holds (0):

Concepts used in more than one role (0):`,
  },
  {
    name: "sets that two declarations hold",
    files: {
      "src/themes.ts": `/** @hime5 shop.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 shop.shown-themes */
export type Shown = readonly Theme[];
/** @hime5 shop.theme-range */
export type Range = readonly [from: Theme, to: Theme];
`,
      "src/a.ts": `/** @hime5 shop.default-theme */
export const DEFAULT_THEME: "light" | "dark" = "light";
/** @hime5 shop.theme-by-hour */
export const THEME_BY_HOUR: Readonly<Record<string, "light" | "dark">> = { day: "light" };
/** @hime5 shop.order-status */
export type OrderStatus = "draft" | "paid" | "shipped";
/** @hime5 shop.cart-status */
export type CartStatus = "draft" | "paid";
`,
    },
    expected: `Similar shapes (0):

Equal value sets (1):
- ["dark" | "light"]: shop.default-theme (src/a.ts:2:14), shop.theme-by-hour (src/a.ts:4:14), shop.themes (src/themes.ts:2:14)

Owner literals in non-owner positions (2):
- src/a.ts:2:48 "light" (expected "dark" | "light") -> shop.themes (src/themes.ts:2:14)
- src/a.ts:4:81 "light" (expected "dark" | "light") -> shop.themes (src/themes.ts:2:14)

Values that another declaration holds (1):
- shop.cart-status (src/a.ts:8:26): The values "draft" | "paid" are a part of shop.order-status at src/a.ts:6. Derive this set from it instead of writing the values again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.

Concepts used in more than one role (0):`,
  },
  {
    name: "constants used as shorthand properties",
    files: {
      "src/a.ts": `/** @hime5 shop.page-size */
const pageSize = 20;
const load = (options: { pageSize: number }): number => options.pageSize;
export const after = (start: number): number => start + pageSize;
export const isLong = (size: number): boolean => size > pageSize;
export const first = (): number => load({ pageSize });
`,
    },
    expected: `Similar shapes (0):

Equal value sets (0):

Owner literals in non-owner positions (0):

Values that another declaration holds (0):

Concepts used in more than one role (1):
- shop.page-size (src/a.ts:2:7) 20: binary-offset (src/a.ts:4:57), comparison (src/a.ts:5:57), property-value pageSize (src/a.ts:6:43)`,
  },
  {
    name: "an owner of a package that is installed twice",
    files: {
      "package.json": '{"name":"fixture","private":true}',
      "packages/a/package.json": '{"name":"a","dependencies":{"dep":"1.0.0"}}',
      "packages/a/tsconfig.json":
        '{"compilerOptions":{"strict":true,"module":"nodenext","target":"esnext","noEmit":true},"include":["src"]}',
      "packages/a/node_modules/dep/package.json":
        '{"name":"dep","version":"1.0.0","types":"index.d.ts"}',
      "packages/a/node_modules/dep/index.d.ts": `/** @hime5 dep.zones */
export declare const ZONES: readonly ["utc-z", "jst-z"];
`,
      "packages/a/src/a.ts": `import { ZONES } from "dep";
const at = (zone: string): string => zone;
export const first = (): string => at("utc-z");
export const zones = ZONES;
`,
      "packages/b/package.json": '{"name":"b","dependencies":{"dep":"1.0.0"}}',
      "packages/b/tsconfig.json":
        '{"compilerOptions":{"strict":true,"module":"nodenext","target":"esnext","noEmit":true},"include":["src"]}',
      "packages/b/node_modules/dep/package.json":
        '{"name":"dep","version":"1.0.0","types":"index.d.ts"}',
      "packages/b/node_modules/dep/index.d.ts": `/** @hime5 dep.zones */
export declare const ZONES: readonly ["utc-z", "jst-z"];
`,
      "packages/b/src/a.ts": `import { ZONES } from "dep";
const at = (zone: string): string => zone;
export const first = (): string => at("utc-z");
export const zones = ZONES;
`,
    },
    expected: `Similar shapes (0):

Equal value sets (0):

Owner literals in non-owner positions (2):
- packages/a/src/a.ts:3:39 "utc-z" (expected string) -> dep.zones (packages/a/node_modules/dep/index.d.ts:2:22)
- packages/b/src/a.ts:3:39 "utc-z" (expected string) -> dep.zones (packages/a/node_modules/dep/index.d.ts:2:22)

Values that another declaration holds (0):

Concepts used in more than one role (0):`,
  },
];
