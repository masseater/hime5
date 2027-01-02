import type { JudgementCase } from "./judgement.test.fixture.ts";

/** @hime5 hime5.test.givers.sorter-package */
const SORTER_PACKAGE = '{"name":"sorter","version":"1.0.0","types":"index.d.ts"}';

/** @hime5 hime5.test.givers.themer-package */
const THEMER_PACKAGE = '{"name":"themer","version":"1.0.0","types":"index.d.ts"}';

/** @hime5 hime5.test.givers.given-cases */
export const GIVEN_CASES: readonly JudgementCase[] = [
  {
    name: "no value that the language or the browser gives",
    files: {
      "src/owners.ts": `/** @hime5 o.shown */
export const SHOWN = ["visible", "hidden", "collapsed"] as const;
/** @hime5 o.widths */
export const WIDTHS = { l: "long", s: "short", n: "narrow", x: "wide" } as const;
/** @hime5 o.kinds */
export const KINDS = { a: "string", b: "number", c: "bigint", d: "boolean", e: "symbol", f: "undefined", g: "object", h: "function", i: "null" } as const;
/** @hime5 o.redirects */
export const REDIRECTS = ["follow", "error", "manual"] as const;
`,
      "src/use.ts": `export const isHidden = (): boolean => document.visibilityState === "hidden";
export const isText = (given: unknown): boolean => typeof given === "string";
export const fetched = (): unknown => fetch("x", { redirect: "manual" });
export const shown = (): unknown => new Intl.DateTimeFormat("en", { weekday: "long" });
export const sized = (given: unknown): number => { switch (typeof given) { case "string": return 1; default: return 2; } };
export const follows = (request: Request): boolean => request.redirect === "manual";
`,
    },
    expected: [],
  },
  {
    name: "no value that a dependency gives, whatever it passes through",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export interface Options { mode: "asc" | "desc"; modes: ("asc" | "desc")[] }
export declare function sort(options: Options): void;
export declare function many(modes: ("asc" | "desc")[]): void;
export declare function rest(...modes: ("asc" | "desc")[]): void;
export declare function current(): "asc" | "desc";
export declare function later(): Promise<"asc" | "desc">;
export declare function each(call: (mode: "asc" | "desc") => void): void;
export declare function pick<Item>(items: readonly Item[], chosen: Item): Item;
export declare const held: { mode: "asc" | "desc" };
`,
      "src/owners.ts": `/** @hime5 o.directions */
export const DIRECTIONS = { up: "asc", down: "desc" } as const;
`,
      "src/use.ts": `import { current, each, held, later, many, pick, rest, sort } from "sorter";
import type { Options } from "sorter";
export const direct = (): void => { sort({ mode: "asc", modes: ["desc"] }); };
export const chosen = (up: boolean): void => { sort({ mode: up ? "asc" : ("desc"), modes: [] }); };
export const listed = (): void => { many(["asc"]); };
export const spread = (): void => { rest("asc", "desc"); };
export const called = (): boolean => current() === "asc";
export const kept = (): boolean => { const now = current(); return now === "asc"; };
export const awaited = async (): Promise<boolean> => (await later()) === "asc";
export const given = (): void => { each((mode) => { if (mode === "asc") { held.mode = "desc"; } }); };
export const split = ({ mode }: Options): boolean => mode === "asc";
export const indexed = ({ modes }: Options): boolean => modes[0] === "asc";
export const looped = ({ modes }: Options): void => { for (const mode of modes) { if (mode === "asc") { sort({ mode, modes }); } } };
export const mapped = ({ modes }: Options): readonly boolean[] => modes.map((mode) => mode === "asc");
export const typed = (mode: Options["mode"]): boolean => mode === "asc";
export const generic = ({ modes }: Options): unknown => pick(modes, "asc");
export const falls = (mode: Options["mode"] | undefined): Options["mode"] => mode ?? "asc";
`,
    },
    expected: [],
  },
  {
    name: "the values that only pass through the language",
    files: {
      "src/owners.ts": `/** @hime5 o.directions */
export const DIRECTIONS = { up: "asc", down: "desc" } as const;
`,
      "src/use.ts": `/** @hime5 u.options */
export interface Options { readonly mode: "asc" | "desc"; readonly modes: readonly ("asc" | "desc")[] }
export const mapped = ({ modes }: Options): readonly boolean[] => modes.map((mode) => mode === "asc");
export const included = ({ modes }: Options): boolean => modes.includes("asc");
export const asserted = ({ mode }: Options): boolean => mode === ("asc" as const);
export const cast = (): Options["mode"] => "asc" as Options["mode"];
`,
    },
    expected: ["src/use.ts:2 owner-value-set", "src/use.ts:2 owner-value-set"],
  },
  {
    name: "no keys, no numbers, no tagged type and no package that the file cannot import",
    files: {
      "node_modules/drag/package.json": '{"name":"drag","version":"1.0.0","types":"index.d.ts"}',
      "node_modules/drag/index.d.ts": `/** @hime5 drag.phases */
export declare const PHASES: readonly ["press", "release", "cancel"];
`,
      "node_modules/sorter/package.json":
        '{"name":"sorter","version":"1.0.0","types":"index.d.ts","dependencies":{"drag":"1.0.0"}}',
      "node_modules/sorter/index.d.ts": `export { PHASES } from "drag";
/** @hime5 sorter.name */
export declare const NAME: "sorter";
`,
      "src/owners.ts": `/** @hime5 o.edges */
export const EDGES = ["start", "move", "end"] as const;
/** @hime5 o.levels */
export const LEVELS = [0, 1, 2] as const;
/** @hime5 o.themes */
export const THEMES = { light: "light", dark: "dark", auto: "auto" } as const;
`,
      "src/use.ts": `import { NAME } from "sorter";
export const named = (given: string): boolean => given === NAME;
/** @hime5 u.range */
export interface Range { readonly start: number; readonly end: number }
export const edge = (at: keyof Range): boolean => at === "start";
/** @hime5 u.bit */
export type Bit = 0 | 1;
export const isSet = (bit: Bit): boolean => bit === 1;
/** @hime5 u.scheme */
export type Scheme = "light" | "dark";
export const isLight = (scheme: Scheme): boolean => scheme === "light";
/** @hime5 u.hand */
export interface Hand { readonly phase: "press" | "release" }
export const isPressed = ({ phase }: Hand): boolean => phase === "press";
`,
    },
    expected: ["src/use.ts:13 owner-value-set"],
  },
  {
    name: "an owner that writes its own union or is frozen",
    files: {
      "src/owners.ts": `/** @hime5 o.sides */
export const SIDES = new Set(["left", "right"] as const);
/** @hime5 o.ways */
export const WAYS = new Set<"up" | "down">(["up", "down"]);
/** @hime5 o.marks */
export const MARKS: ReadonlyArray<"one" | "two"> = ["one", "two"];
/** @hime5 o.signs */
export const SIGNS: ReadonlySet<"plus" | "minus"> = new Set(["plus", "minus"]);
/** @hime5 o.states */
export const STATES = Object.freeze({ draft: "draft", paid: "paid" } as const);
/** @hime5 o.ports */
export const PORTS = ["in", "out"] as readonly ("in" | "out")[];
/** @hime5 o.hands */
export const HANDS: readonly ("left" | "right")[] = ["left", "right"];
`,
      "src/use.ts": `import type { STATES } from "./owners.ts";
export const COPY = Object.freeze({ draft: "draft", paid: "paid" });
export const isDraft = (state: (typeof STATES)[keyof typeof STATES]): boolean => state === "draft";
`,
    },
    expected: ["src/use.ts:2 owner-value-set", "src/use.ts:3 owned-literal"],
  },
  {
    name: "a list that is built from an owner and typed more widely",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "gone"] as const;
/** @hime5 o.tools */
export const TOOLS: ReadonlySet<string> = new Set(["write", "edit"]);
`,
      "src/use.ts": `import { STATUSES, TOOLS } from "./owners.ts";
export const A: ReadonlySet<string> = new Set(STATUSES);
export const B = new Set<string>(STATUSES);
export const C: readonly string[] = STATUSES;
export const D: readonly string[] = [...STATUSES];
export const E: ReadonlySet<string> = new Set([STATUSES[0], STATUSES[1]]);
export const F: readonly string[] = [...TOOLS];
/** @hime5 u.g */
export const G: readonly string[] = [...STATUSES];
/** @hime5 u.open */
export const OPEN = [STATUSES[0], "paid"] as const;
/** @hime5 u.more */
export const MORE: readonly string[] = [...STATUSES, "lost"];
`,
    },
    expected: ["src/use.ts:9 concept-tag", "src/use.ts:11 owner-value-set"],
  },
  {
    name: "a list in a set that the type of a library names",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export type Order = "asc" | "desc" | "none";
`,
      "src/use.ts": `import type { Order } from "sorter";
export const A = new Set<Order>(["asc", "desc"]);
export const B: ReadonlySet<Order> = new Set(["asc", "desc"]);
export const C: ReadonlySet<string> = new Set(["asc", "desc"] satisfies readonly Order[]);
export const D = Object.freeze(["asc", "desc"] satisfies readonly Order[]);
export const E = new Set(["asc", "desc"]);
`,
    },
    expected: ["src/use.ts:6 library-value-set"],
  },
  {
    name: "an owner behind a long chain of derived constants",
    files: {
      "src/chain.ts": `/** @hime5 c.root */
export const ROOT = ["x1", "x2"] as const;
/** @hime5 c.with-front */
export const WITH_FRONT = [...ROOT, "y0"] as const;
/** @hime5 c.with-back */
export const WITH_BACK = [...WITH_FRONT, "y1"] as const;
/** @hime5 c.with-left */
export const WITH_LEFT = [...WITH_BACK, "y2"] as const;
/** @hime5 c.with-right */
export const WITH_RIGHT = [...WITH_LEFT, "y3"] as const;
/** @hime5 c.with-top */
export const WITH_TOP = [...WITH_RIGHT, "y4"] as const;
/** @hime5 c.with-bottom */
export const WITH_BOTTOM = [...WITH_TOP, "y5"] as const;
`,
    },
    expected: [],
  },
  {
    name: "no value that bounds a type parameter of a dependency",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export interface Options { mode: "asc" | "desc" }
export declare function orderBy<Direction extends "asc" | "desc">(column: string, direction: Direction): void;
export declare function many<Direction extends "asc" | "desc">(directions: readonly Direction[]): void;
export declare function held<Mode extends Options["mode"]>(options: { mode: Mode }): void;
export declare function named<Name extends string>(name: Name): void;
`,
      "src/owners.ts": `/** @hime5 o.directions */
export const DIRECTIONS = { up: "asc", down: "desc" } as const;
`,
      "src/use.ts": `import { held, many, named, orderBy, type Options } from "sorter";
export const ordered = (): void => { orderBy("name", "asc"); };
export const listed = (): void => { many(["asc"]); };
export const kept = (): void => { held({ mode: "asc" }); };
export const isUp = <Mode extends Options["mode"]>(mode: Mode): boolean => mode === "asc";
export const called = (): void => { named("asc"); };
`,
    },
    expected: [],
  },
  {
    name: "no value of a tagged type, a dependency or a key, whatever the place adds to its type",
    files: {
      "package.json": '{"name":"fixture","dependencies":{"dep":"1.0.0"}}',
      "node_modules/dep/package.json": '{"name":"dep","version":"1.0.0","types":"index.d.ts"}',
      "node_modules/dep/index.d.ts": `export type Wide = "light" | "dark" | "stuck";
export type Dispatch<A> = (value: A) => void;
export type SetStateAction<S> = S | ((previous: S) => S);
export declare function useState<S>(initial: S | (() => S)): [S, Dispatch<SetStateAction<S>>];
export interface Queue<A> { readonly held: A }
export declare function offer<A>(queue: Queue<A>, message: NoInfer<A>): void;
export declare function pick<T, K extends keyof T>(given: T, key: K): T[K];
`,
      "src/theme.ts": `/** @hime5 site.schemes */
export const SCHEMES = ["light", "dark", "no-preference"] as const;
`,
      "src/css.ts": `import * as dep from "dep";
import { pick, useState, type Wide } from "dep";
import type { SCHEMES } from "./theme.ts";
/** @hime5 css.media-scheme */
export type CssMediaScheme = "light" | "dark" | "no-preference";
/** @hime5 css.query */
export interface Query { readonly scheme?: CssMediaScheme }
export const required = (scheme: CssMediaScheme): boolean => scheme === "dark";
export const optional = (scheme?: CssMediaScheme): boolean => scheme === "dark";
export const nullable = (scheme: CssMediaScheme | null): boolean => scheme === "dark";
export const field = (query: Query): boolean => query.scheme === "dark";
export const query: Query = { scheme: "dark" };
export const chosen = (scheme: Exclude<CssMediaScheme, "no-preference">): boolean => scheme === "dark";
export const calls = (): void => { required("light"); optional("light"); };
export const mapped = (by: ReadonlyMap<string, CssMediaScheme>): boolean => by.get("x") === "dark";
export const fallback = (by: ReadonlyMap<string, CssMediaScheme>): CssMediaScheme => by.get("x") ?? "dark";
export const last = (list: readonly CssMediaScheme[]): boolean => list.at(-1) === "dark";
export const state = (): void => { const [now, setNow] = useState<CssMediaScheme | null>(null); if (now === "dark") { setNow("light"); } };
export const split = ({ scheme = "dark" }: Query): boolean => scheme === "light";
export class Box { last?: CssMediaScheme; is(): boolean { return this.last === "dark"; } }
export const wide = (scheme: Exclude<Wide, "stuck">): boolean => scheme === "dark";
export const wideCalls = (): boolean => wide("dark");
export const partial = (query: Partial<Query>): boolean => query.scheme === "dark";
export const indexed = (scheme: Query["scheme"]): boolean => scheme === "dark";
export const element = (query: Query): boolean => query["scheme"] === "dark";
/** @hime5 css.window */
export const WINDOW = { light: 1, dark: 2 } as const;
export type Key = keyof typeof WINDOW;
export const k1 = (at: keyof typeof WINDOW): boolean => at === "dark";
export const k2 = (at?: Key): boolean => at === "dark";
export const k3 = <K extends keyof typeof WINDOW>(at: K): number => WINDOW[at];
export const k4 = (): number => k3("dark") + pick(WINDOW, "dark");
export const k5 = (at: keyof Partial<{ light: number; dark: number }>): boolean => at === "dark";
export const loose = (scheme: "light" | "dark"): boolean => scheme === "dark";
type Mine = "light" | "dark";
export const mine = (scheme?: Mine): boolean => scheme === "dark";
export type Step = Readonly<{ name: "step"; scheme: (typeof SCHEMES)[number] }> | Readonly<{ name: "end" }>;
export const sent = (log: dep.Queue<Step>): void => { dep.offer(log, { name: "step", scheme: "dark" }); };
export const box = (by: Map<Element, Mine>): boolean => by.get(document.body) === "dark";
`,
    },
    expected: [
      "src/css.ts:34 owner-value-set",
      "src/css.ts:35 owner-value-set",
      "src/css.ts:37 concept-tag",
      "src/css.ts:38 owned-literal",
    ],
  },
  {
    name: "no list that computes its elements, but one that writes them",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export type Kind = "light" | "dark";
export declare const kindOf: (name: string) => Kind;
`,
      "src/owners.ts": `/** @hime5 o.schemes */
export const SCHEMES = ["light", "dark", "system"] as const;
`,
      "src/list.ts": `import { SCHEMES } from "./owners.ts";
/** @hime5 a.css-scheme */
export type CssScheme = "light" | "dark";
/** @hime5 a.row */
export interface Row { readonly scheme: (typeof SCHEMES)[number]; readonly css: CssScheme }
export const s1 = (items: readonly Row[]): string => [...new Set(items.map((item) => item.scheme))].join(",");
export const s2 = (by: Map<string, CssScheme>): number => [...by.values()].length;
declare const pick: (row: Row) => CssScheme;
export const s3 = (row: Row): string => [pick(row)].join(",");
/** @hime5 a.pages */
export const PAGES: readonly Row[] = [];
export const USED = [...new Set(PAGES.map((page) => page.scheme))];
export const bad = (): string => ["light", "dark", "system"].join(",");
export const bad2 = (on: boolean): string => [...(on ? ["light" as const] : []), "dark" as const, "system" as const].join(",");
`,
      "src/use.ts": `import { kindOf } from "sorter";
export const usedIn = (names: readonly string[]): string => [...new Set(names.map(kindOf))].join(",");
`,
    },
    expected: ["src/list.ts:12 concept-tag", "src/list.ts:14 owner-value-set"],
  },
  {
    name: "no value of an object that may be missing",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export interface Init<M> { body?: M; mode?: "light" | "dark" }
export declare function gen<M>(url: string, init?: Init<M>): void;
`,
      "src/owners.ts": `/** @hime5 o.schemes */
export const SCHEMES = ["light", "dark", "system"] as const;
`,
      "src/css.ts": `/** @hime5 css.scheme */
export type CssScheme = "light" | "dark";
/** @hime5 css.options */
export interface Options { readonly scheme?: CssScheme }
/** @hime5 css.rule */
export interface CssRule { readonly scheme: CssScheme; readonly maybe?: CssScheme }
`,
      "src/use.ts": `import { gen } from "sorter";
import type { Options } from "./css.ts";
const paint = (options?: Options): unknown => options;
const color = (options: Options | null): unknown => options;
const shade = (given: { name: string; options?: Options }): unknown => given;
export const a = (): unknown => [paint({ scheme: "dark" }), color({ scheme: "dark" }), shade({ name: "x", options: { scheme: "dark" } })];
export const b = (): Options | undefined => ({ scheme: "dark" });
export const c = (): void => { gen("/a", { body: 1, mode: "light" }); };
`,
    },
    expected: [],
  },
  {
    name: "no value beside a fallback or a choice, or read through an indexed type",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export declare function useScheme(): "light" | "dark" | null | undefined;
`,
      "src/owners.ts": `/** @hime5 o.schemes */
export const SCHEMES = ["light", "dark", "system"] as const;
`,
      "src/css.ts": `/** @hime5 css.scheme */
export type CssScheme = "light" | "dark";
/** @hime5 css.options */
export interface Options { readonly scheme?: CssScheme }
/** @hime5 css.rule */
export interface CssRule { readonly scheme: CssScheme; readonly maybe?: CssScheme }
`,
      "src/use.ts": `import { useScheme } from "sorter";
import type { CssRule } from "./css.ts";
export const label = (): string => { const scheme = useScheme() ?? "light"; return scheme === "dark" ? "Night" : "Day"; };
export const r1 = (rule: CssRule): boolean => { const scheme = rule.maybe ?? "light"; return scheme === "dark"; };
export const r2 = (rule: CssRule): string => (rule.maybe ?? "light").toUpperCase();
export const r3 = (rule: CssRule): string => \`scheme-\${rule.maybe ?? "light"}\`;
export const r4 = (rule?: CssRule): boolean => { const scheme = rule ? rule.scheme : null; return scheme === "dark"; };
export const r5 = (rule?: CssRule): boolean => { const scheme = rule && rule.scheme; return scheme === "dark"; };
export const r6 = (rule?: CssRule): boolean => { const scheme = rule?.maybe ?? rule?.scheme; return scheme === "dark"; };
export const r7 = (forced: boolean, rule: CssRule): boolean => { const scheme = forced ? "light" : rule.maybe; return scheme === "dark"; };
export const n1 = (s: NonNullable<CssRule["maybe"]>): boolean => s === "dark";
export const n2 = (s: CssRule["maybe"] | null): boolean => s === "dark";
export const n3 = (s: ReadonlyMap<string, CssRule["scheme"]>): boolean => s.get("x") === "dark";
/** @hime5 a.card */
export interface Card { readonly look?: NonNullable<CssRule["maybe"]>; readonly face: CssRule["scheme"] | null }
export const n4 = (c: Card): boolean => c.look === "dark" || c.face === "dark";
`,
    },
    expected: [],
  },
  {
    name: "no key of the object that a generic call receives",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export declare function cva<V extends Record<string, Record<string, string>>>(base: string, config: { variants: V; defaultVariants?: { [K in keyof V]?: keyof V[K] | null } }): (props?: { [K in keyof V]?: keyof V[K] | null }) => string;
export interface Form<F> { register(name: keyof F): void }
export declare function useForm<F>(): Form<F>;
`,
      "src/owners.ts": `/** @hime5 o.sizes */
export const SIZES = ["sm", "md", "lg"] as const;
`,
      "src/use.ts": `import { cva, useForm } from "sorter";
import type { SIZES } from "./owners.ts";
/** @hime5 a.gaps */
export const GAPS = { sm: 4, lg: 16 } as const;
const entry = <T extends object>(table: T, key: keyof T): T[keyof T] => table[key];
const entry2 = <T extends object>(table: T, key?: keyof T): unknown => [table, key];
const keysOf = <T extends object>(table: T): readonly (keyof T)[] => Object.keys(table) as (keyof T)[];
export const a = (): unknown => entry(GAPS, "sm");
export const a2 = (): unknown => entry2(GAPS, "sm");
export const b = (): unknown => keysOf(GAPS).some((key) => key === "sm");
export const button = cva("b", { variants: { size: { sm: "x", lg: "y" } }, defaultVariants: { size: "sm" } });
export const c = (): string => button({ size: "lg" });
/** @hime5 a.fields */
export interface Fields { sm: string; lg: string }
export const d = (): void => { const form = useForm<Fields>(); form.register("sm"); };
declare const BY: Record<(typeof SIZES)[number], number>;
export const kept = (): unknown => entry(BY, "sm");
`,
    },
    expected: ["src/use.ts:17 owned-literal"],
  },
  {
    name: "no owner that holds more values than the place takes",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export declare function useState<S>(i: S | (() => S)): [S, (v: S | ((p: S) => S)) => void];
export interface Page { readonly mode: "draft" | "paid"; readonly url: string } export declare function pages(): readonly Page[]; export declare function useMemo<T>(f: () => T, d: unknown[]): T;
`,
      "src/owners.ts": `/** @hime5 o.status */
export const ORDER_STATUS = ["draft", "paid", "void"] as const;
/** @hime5 o.invoice-state */
export type InvoiceState = "draft" | "paid";
/** @hime5 o.invoice */
export interface Invoice { readonly state: InvoiceState; readonly history: readonly InvoiceState[] }
`,
      "src/use.ts": `import { pages, useMemo, useState, type Page } from "sorter";
import type { Invoice, InvoiceState } from "./owners.ts";
export const b = (): void => { const [open, setOpen] = useState<InvoiceState | null>(null); void open; setOpen((now) => now === "paid" ? null : "paid"); };
const update = (change: (now?: InvoiceState) => InvoiceState | undefined): void => { void change; };
export const d = (): void => { update((now) => now === "draft" ? "paid" : undefined); };
export const f: (now: InvoiceState) => InvoiceState | undefined = (now) => now === "draft" ? "paid" : undefined;
export const w = (on: boolean): Promise<InvoiceState> => Promise.resolve(on ? "paid" : "draft");
export const g = (on: boolean): InvoiceState | undefined => (on && "paid") || undefined;
export const a2 = (invoice: Invoice): boolean => [...invoice.history].at(-1) === "paid";
export const c2 = (invoices: readonly Invoice[]): boolean => { const states = invoices.map((invoice) => invoice.state); return states.at(-1) === "paid"; };
export const p1 = (): boolean => pages().map((page) => page.mode).includes("paid");
export const p2 = (page: Page): boolean => useMemo(() => page.mode, [page]) === "paid";
export const p3 = (page: Page): boolean => { const state = { mode: page.mode, url: page.url }; return state.mode === "paid"; };
`,
    },
    expected: [],
  },
  {
    name: "an owner whose type passes through generic calls and callbacks",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export declare function useState<S>(i: S | (() => S)): [S, (v: S | ((p: S) => S)) => void];
export declare function useRef<T>(i: T): { current: T };
`,
      "src/owners.ts": `/** @hime5 o.sizes */
export const SIZES = ["small", "big"] as const; export type Size = (typeof SIZES)[number];
`,
      "src/use.ts": `import { useRef, useState } from "sorter"; import type { Size } from "./owners.ts";
export const a1 = (): boolean => { const [size] = useState<Size>(() => "small"); return size === "big"; };
export const a2 = (): boolean => { const size = useRef<Size>("small"); return size.current === "big"; };
export const a3 = (): boolean => { const by = new Map<string, Size>(); by.set("a", "big"); return by.get("a") === "big"; };
export const a5 = (): boolean => new Set<Size>().has("big");
export const a6 = (size: Size): boolean => size === "big";
`,
    },
    expected: [
      "src/use.ts:2 owned-literal",
      "src/use.ts:2 owned-literal",
      "src/use.ts:3 owned-literal",
      "src/use.ts:3 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
    ],
  },
  {
    name: "no list given to a dependency that also takes other kinds of elements",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export type Io = "pipe" | "ignore" | "inherit";
export declare function run(o: { stdio?: Io | (Io | "ipc" | object | number | null | undefined)[] }): void;
`,
      "src/a.ts": `import { run } from "sorter";
export const a = (): void => run({ stdio: ["ignore", "pipe", "pipe"] });
`,
      "src/b.ts": `import { run } from "sorter";
export const b = (): void => run({ stdio: ["ignore", "pipe", "pipe"] });
`,
    },
    expected: [],
  },
  {
    name: "no value that a tagged type of the same values may give",
    files: {
      "src/owners.ts": `/** @hime5 shop.order */
export const ORDER = ["draft", "paid"] as const;
/** @hime5 shop.invoice */
export type Invoice = "draft" | "paid";
`,
      "src/use.ts": `import type { Invoice, ORDER } from "./owners.ts";
export const settled = (invoices: readonly Invoice[]): boolean => invoices.map((invoice) => invoice).includes("paid");
export const ordered = (order: (typeof ORDER)[number]): boolean => order === "paid";
`,
    },
    expected: ["src/use.ts:3 owned-literal"],
  },
  {
    name: "no value of a dependency or the language that an owner holds exactly",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export type SortDirection = "asc" | "desc";
export interface Opt { order?: "asc" | "desc"; mode: SortDirection }
export declare function endianness(): "asc" | "desc"; export declare function many(list: readonly ("asc" | "desc")[]): void; export declare function rest(...l: ("asc" | "desc")[]): void;
export declare function on(cb: () => "asc" | "desc"): void; export declare const api: { readonly kind: "asc" | "desc"; load(): Promise<"asc" | "desc"> };
export declare function orderBy<D extends "asc" | "desc">(c: string, d: D): void; export declare function useOpt(): Opt;
export type Q = { status: "asc"; a: 1 } | { status: "desc"; b: 2 }; export declare function useQ(): Q;
`,
      "src/owners.ts": `/** @hime5 o.sorts */
export const SORTS = ["asc", "desc"] as const;
/** @hime5 o.outcomes */
export const OUTCOMES = ["fulfilled", "rejected"] as const;
/** @hime5 o.kinds */
export const TYPES = ["string", "number", "bigint", "boolean", "symbol", "undefined", "object", "function"] as const;
`,
      "src/use.ts": `import { api, endianness, many, on, orderBy, rest, useOpt, useQ, type Opt, type SortDirection } from "sorter";
export const a1 = (d?: SortDirection): boolean => d === "asc";
export const a2 = (d: SortDirection | null): boolean => d === "asc";
export const a3 = ({ d }: { readonly d?: SortDirection }): boolean => d === "asc";
export const a4 = (): boolean => endianness() === "asc";
export const a5 = async (): Promise<boolean> => (await api.load()) === "asc";
export const a6 = (o: Opt): void => { o.order = "asc"; many(["asc"]); rest("asc"); on(() => "asc"); orderBy("x", "asc"); };
export const a7 = (): boolean => { const { order, mode } = useOpt(); const q = useQ(); return order === "asc" || mode === "desc" || q.status === "asc"; };
export const a8 = async (jobs: Promise<number>[]): Promise<number> => (await Promise.allSettled(jobs)).filter((r) => r.status === "fulfilled").length;
export const a9 = (x: unknown): boolean => typeof x === "string";
`,
    },
    expected: [],
  },
  {
    name: "no owner named by another part of the type that leads to a place",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export type Mode = "light" | "dark";
`,
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark", "contrast"] as const; export type Theme = (typeof THEMES)[number];
`,
      "src/use.ts": `import type { Mode } from "sorter"; import { THEMES } from "./owners.ts"; import type { Theme } from "./owners.ts";
export const byTheme: Readonly<Record<Theme, Mode>> = { light: "light", dark: "dark", contrast: "dark" };
export const b1 = (theme: Theme): boolean => byTheme[theme] === "dark";
export const b2 = (modes: ReadonlyMap<Theme, Mode>, theme: Theme): boolean => modes.get(theme) === "dark";
export const b3: (theme: Theme) => Mode = (theme) => (theme === THEMES[0] ? "light" : "dark");
export const b4 = (read: () => readonly [Theme, Mode]): boolean => { const [theme, mode] = read(); return theme === THEMES[0] && mode === "dark"; };
export const modeOf = (theme: Theme): Mode => (theme === THEMES[0] ? "light" : "dark");
export const b5 = (theme: Theme): boolean => { const mode = modeOf(theme); const held = { mode: modeOf(theme) }; return mode === "dark" || held.mode === "dark"; };
export const b6 = (themes: readonly Theme[]): number => themes.map(modeOf).filter((mode) => mode === "dark").length;
export const b7 = (): boolean => THEMES.map(modeOf).includes("dark");
export const watch = (theme: Theme, listen: (mode: Mode) => void): void => { listen(modeOf(theme)); };
export const b8 = (theme: Theme, dim: () => void): void => { watch(theme, (mode) => { if (mode === "dark") dim(); }); };
`,
    },
    expected: [],
  },
  {
    name: "one owner where the type that leads to a place names two",
    files: {
      "src/owners.ts": `/** @hime5 o.checks */
export const CHECKS = ["queued", "passed", "failed"] as const; export type Check = (typeof CHECKS)[number];
/** @hime5 o.reviews */
export const REVIEWS = ["passed", "failed"] as const; export type Review = (typeof REVIEWS)[number];
export const reviewOf = (check: Check): Review => (check === CHECKS[0] ? REVIEWS[0] : REVIEWS[1]);
`,
      "src/use.ts": `import { reviewOf } from "./owners.ts"; import type { Check, Review } from "./owners.ts";
export const c1 = (check: Check): boolean => { const review = reviewOf(check); return review === "failed"; };
export const c2 = (checks: readonly Check[]): number => checks.map(reviewOf).filter((review) => review === "failed").length;
export const c3 = (by: Partial<Record<Check, Review>>): boolean => by.queued === "failed";
export const c4 = (by: ReadonlyMap<Check, Review>): void => { for (const [check, review] of by) if (check === "failed" || review === "passed") return; };
`,
    },
    expected: [
      "src/use.ts:2 owned-literal",
      "src/use.ts:3 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:5 owned-literal",
    ],
  },
  {
    name: "an owner that accessors, setters, assertions and wider unions name",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `export declare function useState<S>(i: S | (() => S)): [S, (v: S | ((p: S) => S)) => void];
export interface Ref<A> { readonly held: A } export interface Made<A> { [Symbol.iterator](): Generator<never, A> }
export declare function make<A>(held: A): Made<Ref<A>>; export declare function put<A>(ref: Ref<A>, next: A): Made<void>;
`,
      "src/owners.ts": `/** @hime5 o.sizes */
export const SIZES = ["small", "medium", "big"] as const; export type Size = (typeof SIZES)[number];
`,
      "src/use.ts": `import { make, put, useState } from "sorter"; import { SIZES } from "./owners.ts"; import type { Size } from "./owners.ts";
export const d1 = (): void => { const [, setSize] = useState<Size>("small"); setSize("big"); };
export const d2 = (size: Size | number): boolean => size === "small";
export const d3 = (size: Size | false): boolean => size !== "small";
export const d4 = (gap: Size | readonly Size[]): boolean => gap === "small";
export class Box { #size: Size | undefined;
  get size(): Size { return this.#size ?? "small"; }
  set size(next: Size) { this.#size = next; }
  reset(): void { this.size = "small"; }
  load(): void { this.#size ??= "small"; }
}
export const d5 = (box: Box): boolean => box.size === "big";
export const d6 = (read: () => unknown): boolean => (read() as Size | null) === "big";
export const d7 = (on: (listen: (size: Size) => void) => void): void => { on((size) => { if (size === "big") return; }); };
export const d8 = (sizes: readonly Size[]): boolean => sizes.filter((size) => size !== SIZES[0]).some((size) => size === "big");
export function* d9(): Generator<never, void> { const ref = yield* make<Size>("small"); yield* put(ref, "big"); }
`,
    },
    expected: [
      "src/use.ts:2 owned-literal",
      "src/use.ts:2 owned-literal",
      "src/use.ts:3 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:14 owned-literal",
      "src/use.ts:15 owned-literal",
      "src/use.ts:16 owned-literal",
      "src/use.ts:16 owned-literal",
    ],
  },
  {
    name: "a name beside the one that gives the values",
    files: {
      "node_modules/themer/package.json": THEMER_PACKAGE,
      "node_modules/themer/index.d.ts": `export type PaletteMode = "light" | "dark";
export type SetStateAction<S> = S | ((previous: S) => S);
export type Dispatch<A> = (value: A) => void;
export declare function useState<S>(initial: S | (() => S)): [S, Dispatch<SetStateAction<S>>];
export type Message =
  | { readonly type: "mode"; readonly value: "light" | "dark" }
  | { readonly type: "text"; readonly value: string };
export declare function send(message: Message): void;
`,
      "src/themes.ts": `/** @hime5 app.themes */
export const THEMES = ["light", "dark", "contrast"] as const;
export type Theme = (typeof THEMES)[number];
`,
      "src/use.ts": `import type { PaletteMode } from "themer";
import type { Theme } from "./themes.ts";
/** @hime5 app.settings */
export type Settings = { readonly theme: Theme; readonly mode: PaletteMode };
export const MODE_BY_THEME: Readonly<Record<Theme, PaletteMode>> = { light: "light", dark: "dark", contrast: "dark" };
type Handler = (theme: Theme, mode: PaletteMode) => void;
type Pair = readonly [Theme, PaletteMode];
export const a = (mode: Settings["mode"]): boolean => mode === "dark";
export const b = (): boolean => { const modes = Object.values(MODE_BY_THEME); return modes.includes("dark"); };
export const c = (mode: (typeof MODE_BY_THEME)[Theme]): boolean => mode === "dark";
export const d = (mode: ReturnType<(theme: Theme) => PaletteMode>): boolean => mode === "dark";
export const e = (mode: Parameters<Handler>[1]): boolean => mode === "dark";
export const f = (mode: Pair[1]): boolean => mode === "dark";
export const g = (theme: Settings["theme"]): boolean => theme === "contrast";
export const h = (theme: Parameters<Handler>[0]): boolean => theme === "contrast";
export const i = (theme: Pair[0]): boolean => theme === "contrast";
export const j = (theme: ReturnType<() => Theme>): boolean => theme === "contrast";
`,
    },
    expected: [
      "src/use.ts:6 concept-tag",
      "src/use.ts:7 concept-tag",
      "src/use.ts:14 owned-literal",
      "src/use.ts:15 owned-literal",
      "src/use.ts:16 owned-literal",
      "src/use.ts:17 owned-literal",
    ],
  },
  {
    name: "a member of a union told apart by its tag",
    files: {
      "src/themes.ts": `/** @hime5 app.themes */
export const THEMES = ["light", "dark", "contrast"] as const;
export type Theme = (typeof THEMES)[number];
`,
      "src/use.ts": `import type { Theme } from "./themes.ts";
/** @hime5 app.action */
export type Action =
  | { readonly type: "rename"; readonly value: string }
  | { readonly type: "paint"; readonly value: Theme };
/** @hime5 app.change */
export type Change =
  | { readonly kind: "paint"; readonly value: Theme }
  | { readonly kind: "rename"; readonly value: string };
declare const act: (action: Action) => void;
declare const change: (given: Change) => void;
export const a = (): void => { act({ type: "paint", value: "dark" }); act({ type: "rename", value: "dark" }); };
export const b = (): void => { change({ kind: "paint", value: "dark" }); change({ kind: "rename", value: "dark" }); };
`,
    },
    expected: ["src/use.ts:12 owned-literal", "src/use.ts:13 owned-literal"],
  },
  {
    name: "a map whose keys come from another type",
    files: {
      "src/themes.ts": `/** @hime5 app.themes */
export const THEMES = ["light", "dark", "contrast"] as const;
export type Theme = (typeof THEMES)[number];
`,
      "src/use.ts": `import type { Theme } from "./themes.ts";
/** @hime5 app.row */
export interface Row { readonly id: string; readonly total: number }
export const THEME_BY_COLUMN: { readonly [Key in keyof Row]?: Theme } = { id: "dark" };
export const a = (): boolean => THEME_BY_COLUMN.id === "contrast";
`,
    },
    expected: ["src/use.ts:4 owned-literal", "src/use.ts:5 owned-literal"],
  },
  {
    name: "a generic alias of a dependency filled by the project",
    files: {
      "node_modules/themer/package.json": THEMER_PACKAGE,
      "node_modules/themer/index.d.ts": `export type PaletteMode = "light" | "dark";
export type SetStateAction<S> = S | ((previous: S) => S);
export type Dispatch<A> = (value: A) => void;
export declare function useState<S>(initial: S | (() => S)): [S, Dispatch<SetStateAction<S>>];
export type Message =
  | { readonly type: "mode"; readonly value: "light" | "dark" }
  | { readonly type: "text"; readonly value: string };
export declare function send(message: Message): void;
`,
      "src/use.ts": `import { send, useState } from "themer";
export type Mode = "asc" | "desc";
export const useMode = (): ((next: Mode) => void) => {
  const [, setMode] = useState<Mode>("asc");
  return (next) => { setMode(next); };
};
export const paint = (mode: "light" | "dark"): void => { send({ type: "mode", value: mode }); };
`,
    },
    expected: ["src/use.ts:2 concept-tag", "src/use.ts:7 library-value-set"],
  },
  {
    name: "the row of a table built from an owner",
    files: {
      "node_modules/themer/package.json": THEMER_PACKAGE,
      "node_modules/themer/index.d.ts": `export interface Column<Data> { readonly data: Data; notNull(): this }
export declare function text<const Values extends readonly string[]>(name: string, config: { readonly enum: Values }): Column<Values[number]>;
type Row<Columns extends Record<string, Column<unknown>>> = { [Key in keyof Columns & string]: Columns[Key]["data"] };
export declare function table<Columns extends Record<string, Column<unknown>>>(columns: Columns): { readonly columns: Columns; readonly $inferSelect: Row<Columns> };
`,
      "src/table.ts": `import { table, text } from "themer";
/** @hime5 app.record */
export const RECORD = { todo: "todo", goal: "goal", event: "event" } as const;
export const RECORDS = [RECORD.todo, RECORD.goal, RECORD.event] as const;
export const records = table({ record: text("record", { enum: RECORDS }).notNull() });
export type RecordRow = typeof records.$inferSelect;
export type RecordName = RecordRow["record"];
`,
      "src/use.ts": `import { records } from "./table.ts";
import type { RecordName, RecordRow } from "./table.ts";
export const a = (row: RecordRow): boolean => row.record === "todo";
export const b = (name: RecordName): boolean => name === "goal";
export const c = (row: typeof records.$inferSelect): boolean => row.record === "event";
export const d = (names: readonly RecordName[]): boolean => names.includes("todo");
`,
    },
    expected: [
      "src/table.ts:5 concept-tag",
      "src/use.ts:3 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
    ],
  },
  {
    name: "one finding for a value that asserts the type of an owner",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Status } from "./owners.ts";
/** @hime5 u.initial */
export const initial = { status: "draft" as Status, items: 0 };
/** @hime5 u.checked */
export const checked = { status: "paid" satisfies Status, retries: 3 };
/** @hime5 u.frozen */
export const frozen = Object.freeze({ status: "draft" as Status, items: 0 });
/** @hime5 u.held */
export const held = { statuses: ["paid" as Status], count: 1 };
/** @hime5 u.moved */
export const moved = { from: "draft" as Status, to: "paid" as Status };
/** @hime5 u.listed */
export const listed = ["paid" as Status, "draft" as Status];
export const open = (): readonly Status[] => { const shown = ["paid" as Status]; return shown; };
`,
    },
    expected: [
      "src/use.ts:3 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:14 owned-literal",
    ],
  },
  {
    name: "the parameter of a callback held in a map, a list or an option",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "node_modules/themer/package.json": THEMER_PACKAGE,
      "node_modules/themer/index.d.ts": `export type Shade = "draft" | "paid";
export declare function match<None, Item, Some = None>(items: readonly Item[], cases: { readonly onNone: () => None; readonly onSome: (item: Item) => Some }): None | Some;
export declare function decoder<Item>(items: readonly Item[]): (input: unknown) => Item;
export interface Work<Done, Failed = never> { readonly done: Done; readonly failed: Failed }
export declare function succeed<Done>(done: Done): Work<Done>;
export declare function gen<Step, Done>(run: () => Generator<Step, Done, never>): Work<Done>;
export declare function all<Item>(...items: readonly Item[]): ReadonlySet<Item>;
`,
      "src/use.ts": `import { match } from "themer";
import type { Kind, Status } from "./owners.ts";
type Render = (status: Status) => string;
export const a: Record<Kind, (status: Status) => string> = { card: (status) => (status === "paid" ? "P" : "O"), row: (status) => status };
export const b = { card: (status) => (status === "paid" ? "P" : "O") } satisfies Partial<Record<Kind, Render>>;
export const c: { readonly [Key in Kind]?: Render } = { card: (status) => (status === "paid" ? "P" : "O") };
export const d: { readonly [key: string]: Render } = { card: (status) => (status === "paid" ? "P" : "O") };
export const e: readonly Render[] = [(status) => (status === "paid" ? "P" : "O")];
export const f: { card(status: Status): string } = { card(status) { return status === "paid" ? "P" : "O"; } };
export const g = (given: readonly Status[]): string => match(given, { onNone: () => "draft", onSome: (status) => (status === "paid" ? "P" : "O") });
`,
    },
    expected: [
      "src/use.ts:3 concept-tag",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
    ],
  },
  {
    name: "a value that a generic call hands on to an annotated place",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "node_modules/themer/package.json": THEMER_PACKAGE,
      "node_modules/themer/index.d.ts": `export type Shade = "draft" | "paid";
export declare function match<None, Item, Some = None>(items: readonly Item[], cases: { readonly onNone: () => None; readonly onSome: (item: Item) => Some }): None | Some;
export declare function decoder<Item>(items: readonly Item[]): (input: unknown) => Item;
export interface Work<Done, Failed = never> { readonly done: Done; readonly failed: Failed }
export declare function succeed<Done>(done: Done): Work<Done>;
export declare function gen<Step, Done>(run: () => Generator<Step, Done, never>): Work<Done>;
export declare function all<Item>(...items: readonly Item[]): ReadonlySet<Item>;
`,
      "src/use.ts": `import { all, gen, match, succeed } from "themer";
import type { Shade, Work } from "themer";
import type { Kind, Status } from "./owners.ts";
interface Row { readonly isOk: boolean }
export const a: ReadonlySet<Status> = new Set(["paid", "shipped"]);
export const b: ReadonlyMap<string, Status> = new Map([["draft", "paid"]]);
export const c: readonly Status[] = Object.freeze(["paid", "draft"]);
export const d: { readonly status: Status; readonly label: string } = Object.freeze({ status: "paid", label: "draft" });
export const e = (rows: readonly Row[]): readonly Status[] => rows.map((row) => (row.isOk ? "paid" : "draft"));
export const f = (rows: readonly Row[]): readonly Status[] => rows.flatMap((row) => (row.isOk ? ["paid"] : []));
export const g = (): Promise<Status> => Promise.resolve("paid");
export const h = (): Work<Status> => gen(function* () { yield* []; return "paid"; });
export const i = (take: (kinds: ReadonlySet<Kind>) => void): void => { take(new Set(["card"])); take(all("row")); };
export const j = (): Work<readonly Status[]> => succeed(Object.freeze(["paid"]));
export const k = (given: readonly Status[]): Shade => match(given, { onNone: () => "draft", onSome: () => "paid" });
`,
    },
    expected: [
      "src/use.ts:4 concept-tag",
      "src/use.ts:5 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:14 owned-literal",
    ],
  },
  {
    name: "an owner given to the first call of a curried one",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "node_modules/themer/package.json": THEMER_PACKAGE,
      "node_modules/themer/index.d.ts": `export type Shade = "draft" | "paid";
export declare function match<None, Item, Some = None>(items: readonly Item[], cases: { readonly onNone: () => None; readonly onSome: (item: Item) => Some }): None | Some;
export declare function decoder<Item>(items: readonly Item[]): (input: unknown) => Item;
export interface Work<Done, Failed = never> { readonly done: Done; readonly failed: Failed }
export declare function succeed<Done>(done: Done): Work<Done>;
export declare function gen<Step, Done>(run: () => Generator<Step, Done, never>): Work<Done>;
export declare function all<Item>(...items: readonly Item[]): ReadonlySet<Item>;
`,
      "src/use.ts": `import { decoder } from "themer";
import { STATUSES } from "./owners.ts";
import type { Status } from "./owners.ts";
const made = <Item>() => (item: Item): Item => item;
export const a = (input: unknown): boolean => decoder(STATUSES)(input) === "paid";
export const b = (): Status => made<Status>()("paid");
`,
    },
    expected: ["src/use.ts:5 owned-literal", "src/use.ts:6 owned-literal"],
  },
  {
    name: "the member of a result that a call gives",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Kind, Status } from "./owners.ts";
interface Ok<Value> { readonly isOk: true; readonly value: Value }
interface Failed<Reason> { readonly isOk: false; readonly reason: Reason }
type Result<Value, Reason> = Ok<Value> | Failed<Reason>;
type Settled<Value, Reason> = { readonly isOk: true; readonly value: Value } | { readonly isOk: false; readonly reason: Reason };
const ok = <Value>(value: Value): Ok<Value> => ({ isOk: true, value });
const failed = <Reason>(reason: Reason): Failed<Reason> => ({ isOk: false, reason });
const settled = <Value>(value: Value): Settled<Value, never> => ({ isOk: true, value });
const listed = <Value>(value: Value) => [value];
export const a = (): Result<Status, Kind> => ok("paid");
export const b = (): Result<string, Kind> => ok("card");
export const c = (): Result<Status, Kind> => failed("card");
export const d = (): Settled<Status, Error> => settled("paid");
export const e = (): readonly Status[] => listed("paid");
`,
    },
    expected: [
      "src/use.ts:10 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:14 owned-literal",
    ],
  },
  {
    name: "a property of an interface that a generic call hands on",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Kind, Status } from "./owners.ts";
interface Order { readonly id: string; readonly status: Status }
type Change = { readonly of: "order"; readonly to: Status } | { readonly of: "method"; readonly to: Kind };
interface Head { readonly "x-status": Status; readonly "x-kind": Kind }
export const a = (ids: readonly string[]): readonly Order[] => ids.map((id) => ({ id, status: "draft" }));
export const b: Order = Object.freeze({ id: "draft", status: "draft" });
export const c = (): Promise<Order> => Promise.resolve({ id: "1", status: "draft" });
export const d = (ids: readonly string[]): readonly Change[] => ids.map(() => ({ of: "method", to: "card" }));
export const e: Head = { "x-status": "paid", "x-kind": "card" };
export const f: Head = Object.freeze({ ["x-status"]: "paid", "x-kind": "row" });
export const g = (head: Head): boolean => head["x-status"] === "paid";
export const h = ({ "x-kind": kind = "card" }: Partial<Head>): string => kind;
export const i: Readonly<Record<string, Status>> = Object.freeze({ red: "draft", green: "paid" });
`,
    },
    expected: [
      "src/use.ts:2 concept-tag",
      "src/use.ts:3 concept-tag",
      "src/use.ts:4 concept-tag",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:13 owned-literal",
    ],
  },
  {
    name: "the part of a place among owners of equal values",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "node_modules/themer/package.json": THEMER_PACKAGE,
      "node_modules/themer/index.d.ts": `export type Scheme = "light" | "dark";
export declare class Subject<Value> { constructor(value: Value); next(value: Value): void; readonly value: Value }
`,
      "src/use.ts": `import type { Scheme } from "themer";
import type { Print, Theme } from "./owners.ts";
export const a = (themes: readonly Theme[]): readonly Scheme[] => themes.map((theme) => (theme === "dark" ? "dark" : "light"));
export const b = (themes: readonly Theme[]): readonly Print[] => themes.map(() => "light");
export const c: Record<Theme, Scheme> = { light: "light", dark: "dark" };
export const d: Record<Theme, Print> = { light: "light", dark: "dark" };
export const e: ReadonlyMap<Theme, Print> = new Map([["light", "dark"]]);
export const f: readonly [Theme, Scheme] = ["light", "light"];
export const g = (themes: readonly Theme[]): Print => themes.reduce<Print>((last, theme) => (theme === "dark" ? "dark" : last), "light");
export const h = (given: ReadonlyMap<Theme, Print>): boolean => given.get("light") === "dark";
export const i = (given: Record<Theme, Scheme>, theme: Theme): boolean => given[theme] === "dark";
export const j = (given: ReadonlyMap<Theme, Print>): void => { given.forEach((print, theme) => { if (print === "light" && theme === "dark") { given.keys(); } }); };
`,
    },
    expected: [
      "src/use.ts:3 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:12 owned-literal",
    ],
  },
  {
    name: "a value given to the constructor or a method of a generic class",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "node_modules/themer/package.json": THEMER_PACKAGE,
      "node_modules/themer/index.d.ts": `export type Scheme = "light" | "dark";
export declare class Subject<Value> { constructor(value: Value); next(value: Value): void; readonly value: Value }
`,
      "src/use.ts": `import { Subject } from "themer";
import type { Status } from "./owners.ts";
class Signal<Value> { public readonly value: Value; public constructor(value: Value) { this.value = value; } }
export const a: Subject<Status> = new Subject("draft");
export const b = (): Signal<Status> => new Signal("paid");
export const c = (subject: Subject<Status>): void => { subject.next("paid"); };
export const d = (subject: Subject<Status>): boolean => subject.value === "paid";
`,
    },
    expected: [
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
    ],
  },
  {
    name: "a value handed on by an asynchronous call",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Status } from "./owners.ts";
declare const save: () => Promise<boolean>;
declare const transaction: <Done>(run: () => Promise<Done>) => Promise<Done>;
export const a = async (): Promise<Status> => transaction(async () => { const isSaved = await save(); return isSaved ? "paid" : "draft"; });
export const b = async (): Promise<void> => { const status: Status = await transaction(async () => "paid"); await transaction(async () => status); };
export const c = (): Promise<Status> => save().then((isSaved) => (isSaved ? "paid" : "draft"));
export const d = async (find: () => Promise<Status>): Promise<Status> => find().catch(() => "draft");
export const e = async (): Promise<{ readonly status: Status }> => ({ status: await transaction(async () => "paid") });
`,
    },
    expected: [
      "src/use.ts:4 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:8 owned-literal",
    ],
  },
  {
    name: "types that hold themselves on the way to a place",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Status } from "./owners.ts";
/** @hime5 u.json */
export type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };
type Tree<Value> = Value | readonly Tree<Value>[] | { readonly next: Tree<readonly Value[]> };
type Turning = { readonly next: Turning["next"] };
type Mapped<Value> = { readonly [Key in "next" | "value"]: Mapped<Mapped<Value>>[Key] };
const toJson = <Value>(value: Value): Json => JSON.parse(JSON.stringify(value)) as Json;
const grown = <Value>(value: Value): Tree<Value> => value;
export const a = (id: number): Json => toJson({ id, status: "paid" });
export const b = (): Tree<Status> => grown("paid");
export const c = (): Turning => Object.freeze({ next: { next: "paid" } });
export const d: Mapped<Status> = [[async () => "paid"]];
`,
    },
    expected: ["src/use.ts:5 concept-tag", "src/use.ts:10 owned-literal"],
  },
  {
    name: "a long chain of calls on a type with three parameters",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Status } from "./owners.ts";
/** @hime5 u.tables */
export interface Tables { readonly orders: { readonly name: string; readonly status: Status } }
interface Query<Held, Table extends keyof Held, Result> {
  where<Key extends keyof Result>(key: Key, operator: "=" | "!=", value: Result[Key]): Query<Held, Table, Result>;
  found(): readonly Result[];
}
declare const query: Query<Tables, "orders", Tables["orders"]>;
export const drafts = (): number => query
  .where("name", "=", "0")
  .where("name", "=", "1")
  .where("name", "=", "2")
  .where("name", "=", "3")
  .where("name", "=", "4")
  .where("name", "=", "5")
  .where("name", "=", "6")
  .where("name", "=", "7")
  .where("name", "=", "8")
  .where("name", "=", "9")
  .where("name", "=", "10")
  .where("name", "=", "11")
  .where("name", "=", "12")
  .where("name", "=", "13")
  .where("name", "=", "14")
  .where("name", "=", "15")
  .where("name", "=", "16")
  .where("name", "=", "17")
  .where("name", "=", "18")
  .where("name", "=", "19")
  .where("name", "=", "20")
  .where("name", "=", "21")
  .where("name", "=", "22")
  .where("name", "=", "23")
  .where("name", "=", "24")
  .where("name", "=", "25")
  .where("name", "=", "26")
  .where("name", "=", "27")
  .where("name", "=", "28")
  .where("name", "=", "29")
  .found().filter((row) => row.status === "draft").length;
`,
    },
    expected: ["src/use.ts:40 owned-literal"],
  },
  {
    name: "a tree of types beside the value that a generic call hands on",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Status } from "./owners.ts";
/** @hime5 u.pairing */
type Pairing = { readonly left: Expression; readonly right: Expression };
/** @hime5 u.unary */
type Unary = { readonly operand: Expression };
/** @hime5 u.call */
type Call = { readonly callee: Expression; readonly given: readonly Expression[] };
/** @hime5 u.conditional */
type Conditional = { readonly test: Expression; readonly yes: Expression; readonly no: Expression };
/** @hime5 u.index */
type Index = { readonly held: Expression; readonly index: Expression };
/** @hime5 u.expression */
type Expression = Pairing | Unary | Call | Conditional | Index | { readonly text: string };
declare const tree: Expression;
const parsed = <Value>(value: Value): { readonly value: Value; readonly tree: Expression } => ({ value, tree });
export const held: { readonly value: Status; readonly tree: Expression } = parsed("paid");
`,
    },
    expected: ["src/use.ts:16 owned-literal"],
  },
  {
    name: "a list where one value or a list may stand, and the default of an element",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Kind, Status } from "./owners.ts";
export const a: Kind | readonly Kind[] = ["card"];
export const b: { readonly status?: Status | readonly Status[] } = { status: ["draft", "paid"] };
export const c: Status | readonly [Status, { readonly isFixed: boolean }] = ["draft", { isFixed: true }];
export const d = ([status = "draft"]: readonly Status[]): Status => status;
export const e = ([status = "draft", kind = "card"]: readonly [Status?, Kind?]): string => \`\${status}\${kind}\`;
`,
    },
    expected: [
      "src/use.ts:2 owned-literal",
      "src/use.ts:3 owned-literal",
      "src/use.ts:3 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:6 owned-literal",
    ],
  },
];

/** @hime5 hime5.test.givers.advice-cases */
export const ADVICE_CASES: readonly JudgementCase[] = [
  {
    name: "an owner that its package does not export",
    files: {
      "node_modules/sorter/package.json": SORTER_PACKAGE,
      "node_modules/sorter/index.d.ts": `/** @hime5 dep.markers */
declare const MARKERS: readonly ["Cargo.toml", "pom.xml"];
/** @hime5 dep.inner */
declare const INNER: readonly ["in-a", "in-b"];
/** @hime5 dep.mode */
declare const MODE: readonly ["mode-a", "mode-b"];
/** @hime5 dep.box */
declare const BOX: readonly ["box-a", "box-b"];
/** @hime5 dep.space */
declare const SPACE: readonly ["space-a", "space-b"];
type Inner = (typeof INNER)[number];
export type Outer = Inner;
export interface Opts { readonly mode: (typeof MODE)[number] }
export declare class Box { static readonly modes: typeof BOX }
export declare namespace Space { const modes: typeof SPACE; }
export * as ns from "./ns.js";
export declare const inline: (marker: (typeof MARKERS)[number]) => void;
`,
      "node_modules/sorter/ns.d.ts": `/** @hime5 dep.names */
export declare const NAMES: readonly ["ns-a", "ns-b"];
`,
      "src/use.ts": `import { inline } from "sorter";
export const call = (): void => { inline("Cargo.toml"); };
export const MORE = ["Cargo.toml", "pom.xml", "go.mod"] as const;
export const A = ["in-a", "in-b"] as const;
export const B = ["mode-a", "mode-b"] as const;
export const C = ["box-a", "box-b"] as const;
export const D = ["space-a", "space-b"] as const;
export const E = ["ns-a", "ns-b"] as const;
`,
    },
    expected: [
      'src/use.ts:2 owned-literal "Cargo.toml" is a value of dep.markers (MARKERS) at node_modules/sorter/index.d.ts:2. The package does not export it. Let the package export the owner, and write the value through it.',
      'src/use.ts:3 owner-extension This set adds "go.mod" to dep.markers (MARKERS) at node_modules/sorter/index.d.ts:2. The package does not export them. Let the package export the owner and build this set from it. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/use.ts:4 owner-value-set The values "in-a" | "in-b" are owned by dep.inner (INNER) at node_modules/sorter/index.d.ts:4. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/use.ts:5 owner-value-set The values "mode-a" | "mode-b" are owned by dep.mode (MODE) at node_modules/sorter/index.d.ts:6. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/use.ts:6 owner-value-set The values "box-a" | "box-b" are owned by dep.box (BOX) at node_modules/sorter/index.d.ts:8. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/use.ts:7 owner-value-set The values "space-a" | "space-b" are owned by dep.space (SPACE) at node_modules/sorter/index.d.ts:10. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/use.ts:8 owner-value-set The values "ns-a" | "ns-b" are owned by dep.names (NAMES) at node_modules/sorter/ns.d.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "an owner whose type does not hold its values",
    files: {
      "src/owners.ts": `/** @hime5 o.tools */
export const TOOLS: ReadonlySet<string> = new Set(["write", "edit"]);
`,
      "src/use.ts": `export const writes = (tool: "write" | "edit"): boolean => tool === "write";
`,
    },
    expected: [
      'src/use.ts:1 owner-value-set The values "edit" | "write" are owned by o.tools (TOOLS) at src/owners.ts:2. Derive this set from the owner instead of restating it. The type of the owner does not hold its values, so write the owner `as const` without a wider annotation when a type needs them. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "an owner that holds a number no JSON can write",
    files: {
      "src/owners.ts": `/** @hime5 o.limits */
export const LIMITS = [1e999, -1e999, 2] as const;
/** @hime5 o.bound */
export type Bound = 1e999 | "none";
/** @hime5 o.sizes */
export const SIZES = [8, 16] as const;
`,
      "src/use.ts": `/** @hime5 u.limits */
export const limits = [1e999, -1e999, 2] as const;
export const size = (given: 8 | 16): boolean => given === 8;
`,
    },
    expected: [
      "src/use.ts:3 duplicate-value-set The values 8 | 16 are the values of o.sizes at src/owners.ts:6. Derive this set from it instead of writing the values again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.",
    ],
  },
  {
    name: "the owner that the tag of a union selects",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
/** @hime5 u.change */
type Change = { readonly of: "theme"; readonly to: Theme } | { readonly of: "print"; readonly to: Print };
export const a = (): Change => ({ of: "print", to: "dark" });
export const b = (send: (change: Change) => void): void => { send({ of: "print", to: "dark" }); };
export const c = (change: Change): boolean => change.of === "print" && change.to === "dark";
export const e = (change: Change): boolean => { switch (change.of) { case "theme": return change.to === "light"; case "print": return change.to === "dark"; } };
`,
    },
    expected: [
      'src/use.ts:4 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:5 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:7 owned-literal "light" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:7 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "the owner of the one element or property that a pattern takes",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
export const a = (rows: readonly (readonly [Theme, Print])[]): number => rows.filter(([, print]) => print === "dark").length;
export const b = (table: ReadonlyMap<Theme, Print>): boolean => { for (const [, print] of table) { if (print === "dark") { return true; } } return false; };
export const c = ({ light: print }: Record<Theme, Print>): boolean => print === "dark";
export const d = (table: Record<Theme, Print>): number => Object.values(table).filter((print) => print === "dark").length;
export const e = (table: Record<Theme, Print>): number => Object.entries(table).filter(([, print]) => print === "dark").length;
`,
    },
    expected: [
      'src/use.ts:2 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:3 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:4 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:5 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "the second type argument of a value without an annotation",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
export const a = (theme: Theme): boolean => { const held = new Map<Theme, Print>(); return held.get(theme) === "dark"; };
export class Prints { readonly #byTheme = new Map<Theme, Print>(); public reset(theme: Theme): void { this.#byTheme.set(theme, "dark"); } }
export const b = (themes: readonly Theme[]): ReadonlyMap<Theme, Print> => new Map(themes.map((theme) => [theme, theme === "dark" ? "dark" : "light"]));
`,
    },
    expected: [
      'src/use.ts:2 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:3 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:4 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:4 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:4 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
];
