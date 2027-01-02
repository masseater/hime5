import type { JudgementCase } from "./judgement.test.fixture.ts";

/** @hime5 hime5.test.type-arguments.type-argument-cases */
export const TYPE_ARGUMENT_CASES: readonly JudgementCase[] = [
  {
    name: "a member inherited from a generic type alias",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Status } from "./owners.ts";
type FieldProps<Value> = { readonly value?: Value; readonly onChange: (next: Value) => void };
/** @hime5 u.status-field */
interface StatusField extends FieldProps<Status> { readonly label: string }
/** @hime5 u.picked */
interface Picked extends Pick<FieldProps<Status>, "value"> { readonly label: string }
/** @hime5 u.partial */
interface Omitted extends Partial<Omit<FieldProps<Status>, "onChange">> { readonly label: string }
/** @hime5 u.deep */
interface Deep extends Readonly<StatusField> { readonly depth: number }
export const a = (field: StatusField): void => { if (field.value === "draft") { field.onChange("paid"); } };
export const b = (field?: Picked): boolean => field?.value === "draft";
export const c = ({ value }: Omitted): boolean => value === "draft";
export const d = (fields: readonly Deep[]): boolean => fields[0]?.value === "draft";
export const e = (value: StatusField["value"]): boolean => value === "draft";
export const f: Deep["value"] = "paid";
`,
    },
    expected: [
      "src/use.ts:11 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:14 owned-literal",
      "src/use.ts:15 owned-literal",
      "src/use.ts:16 owned-literal",
    ],
  },
  {
    name: "a callback annotated with a generic function type",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Status } from "./owners.ts";
type Predicate<Value> = (value: Value) => boolean;
interface Cell<Value> { readonly render: (value: Value) => string; readonly test?: Predicate<Value> }
declare const use: (predicate: Predicate<Status>) => void;
declare const pick: <Value>(value: Value, predicate: Predicate<Value>) => void;
export const a: Predicate<Status> = (status) => status === "draft";
export const b: Cell<Status> = { render: (status) => (status === "draft" ? "D" : "O"), test: (status) => status === "paid" };
export const c: readonly Predicate<Status>[] = [(status) => status === "draft"];
export const d = (): Predicate<Status> => (status) => status === "draft";
export const e = (status: Status): void => { use((given) => given === "draft"); pick(status, (given) => given === "paid"); };
export const f: Cell<Status> = { render(status) { return status === "draft" ? "D" : "O"; } };
`,
    },
    expected: [
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:11 owned-literal",
    ],
  },
  {
    name: "a shorthand property",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Status } from "./owners.ts";
declare const useStatus: () => readonly [Status, (next: Status) => void];
export const a = (status: Status): boolean => { const order = { status, count: 1 }; return order.status === "draft"; };
export const b = (status: Status): boolean => { const order = { status: status, count: 1 }; return order.status === "draft"; };
export const useOrder = () => { const [status, setStatus] = useStatus(); return { status, setStatus }; };
export const c = (): void => { const { status, setStatus } = useOrder(); if (status === "draft") { setStatus("paid"); } };
export const d = (all: readonly Status[]): number => all.map((status, index) => ({ status, index })).filter(({ status }) => status === "draft").length;
`,
    },
    expected: [
      "src/use.ts:3 owned-literal",
      "src/use.ts:4 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
    ],
  },
  {
    name: "the properties of a generic component written in JSX",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "tsconfig.json": `{ "compilerOptions": { "strict": true, "module": "nodenext", "target": "esnext", "allowImportingTsExtensions": true, "noEmit": true, "jsx": "react-jsx", "jsxImportSource": "rt" }, "include": ["src"] }`,
      "node_modules/rt/package.json": `{ "name": "rt", "version": "1.0.0", "exports": { "./jsx-runtime": { "types": "./jsx-runtime.d.ts" } } }`,
      "node_modules/rt/jsx-runtime.d.ts": `export declare namespace JSX { interface Element { readonly tag: string } interface IntrinsicElements { readonly div: { readonly title?: string; readonly children?: unknown } } interface ElementChildrenAttribute { readonly children: unknown } }
export declare const jsx: (tag: unknown, props: unknown) => JSX.Element;
export declare const jsxs: typeof jsx;
`,
      "src/use.tsx": `import type { Status } from "./owners.ts";
import type { JSX } from "rt/jsx-runtime";
type SelectProps<Value extends string> = { readonly value: Value; readonly onChange?: (next: Value) => void; readonly children?: (held: Value) => JSX.Element };
declare function Select<Value extends string>(props: SelectProps<Value>): JSX.Element;
interface Provider<Props> { (props: Props): JSX.Element; readonly displayName?: string }
interface Context<Held> extends Provider<{ readonly value: Held; readonly children?: unknown }> { readonly initial: Held }
declare const createContext: <Held>(initial: Held) => Context<Held>;
const Current = createContext<Status>("shipped");
export const a = (): JSX.Element => <Select<Status> value="draft" onChange={(next) => next === "paid"} />;
export const b = (): JSX.Element => Select<Status>({ value: "draft", onChange: (next) => next === "paid" });
export const c = (): JSX.Element => <Current value="paid"><div title="draft" /></Current>;
export const d = (isPaid: boolean): JSX.Element => <Select<Status> value={isPaid ? "paid" : "draft"}>{(held) => <div title={held === "draft" ? "D" : "O"} />}</Select>;
export const e = (status: Status): JSX.Element => <Select value={status} onChange={(next) => next === "paid"} />;
`,
    },
    expected: [
      "src/use.tsx:8 owned-literal",
      "src/use.tsx:9 owned-literal",
      "src/use.tsx:9 owned-literal",
      "src/use.tsx:10 owned-literal",
      "src/use.tsx:10 owned-literal",
      "src/use.tsx:11 owned-literal",
      "src/use.tsx:12 owned-literal",
      "src/use.tsx:12 owned-literal",
      "src/use.tsx:12 owned-literal",
      "src/use.tsx:13 owned-literal",
    ],
  },
  {
    name: "a class that inherits its constructor",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Kind, Status } from "./owners.ts";
class Box<Left, Right> { public constructor(public readonly left: Left, public readonly right: Right) {} }
class Half<Item> extends Box<Kind, Item> {}
class Turned<Left, Right> extends Box<Right, Left> {}
class Statuses extends Set<Status> {}
class Kinds<Item> extends Map<Status, Item> {}
class Field<Value> { public constructor(public value: Value) {} public set(next: Value): void { this.value = next; } }
class StatusField extends Field<Status> {}
/** @hime5 u.field */
const field = new StatusField("draft");
export const a = (): readonly unknown[] => [new Half<Status>("card", "paid"), new Turned<Status, Kind>("row", "draft")];
export const b = (): readonly unknown[] => [new Statuses(["draft"]), new Kinds<Kind>([["draft", "card"]])];
export const c = (): void => { if (field.value === "draft") { field.set("paid"); } };
export const d = (status: Status): boolean => { const held = new Field(status); held.set("paid"); return held.value === "draft"; };
`,
    },
    expected: [
      "src/use.ts:10 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:14 owned-literal",
      "src/use.ts:14 owned-literal",
    ],
  },
  {
    name: "the method that returns its receiver, or a callback among the rest of the arguments",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "src/use.ts": `import type { Status } from "./owners.ts";
declare class Query<Value> { public where(value: Value): this; public not(value: Value): this; public when(test: (value: Value) => boolean): this }
type Predicate<Value> = (value: Value) => boolean;
declare const every: (...tests: readonly Predicate<Status>[]) => void;
export const a = (all: Query<Status>): Query<Status> => all.where("draft").not("paid").when((status) => status === "draft");
export const b = (all: Query<Status>): void => { const open = all.not("paid"); open.where("draft"); };
export const c = (): void => { every((status) => status === "draft", (status) => status === "paid"); };
`,
    },
    expected: [
      "src/use.ts:5 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:7 owned-literal",
    ],
  },
  {
    name: "a class component and an owner among the properties",
    files: {
      "src/owners.ts": `/** @hime5 o.statuses */
export const STATUSES = ["draft", "paid", "shipped"] as const;
export type Status = (typeof STATUSES)[number];
/** @hime5 o.kinds */
export const KINDS = ["card", "row"] as const;
export type Kind = (typeof KINDS)[number];
`,
      "tsconfig.json": `{ "compilerOptions": { "strict": true, "module": "nodenext", "target": "esnext", "allowImportingTsExtensions": true, "noEmit": true, "jsx": "react-jsx", "jsxImportSource": "rt" }, "include": ["src"] }`,
      "node_modules/rt/package.json": `{ "name": "rt", "version": "1.0.0", "exports": { "./jsx-runtime": { "types": "./jsx-runtime.d.ts" } } }`,
      "node_modules/rt/jsx-runtime.d.ts": `export declare namespace JSX { interface Element { readonly tag: string } interface ElementClass { render(): unknown } interface ElementAttributesProperty { readonly props: unknown } interface IntrinsicElements { readonly div: { readonly title?: string } } }
export declare const jsx: (tag: unknown, props: unknown) => JSX.Element;
export declare const jsxs: typeof jsx;
`,
      "src/use.tsx": `import type { JSX } from "rt/jsx-runtime";
import { STATUSES } from "./owners.ts";
import type { Status } from "./owners.ts";
declare class Component<Props> { public constructor(props: Props); public readonly props: Readonly<Props>; public render(): unknown }
interface PickerProps<Row> { readonly selected: Row; readonly onPick: (row: Row) => unknown }
class Picker extends Component<PickerProps<Status>> {}
class Table<Row> extends Component<PickerProps<Row>> {}
interface SelectProps<Value extends string> { readonly options: readonly Value[]; readonly onChange: (next: Value) => unknown }
declare const Select: <Value extends string>(props: SelectProps<Value>) => JSX.Element;
export const a = (): JSX.Element => <Picker selected="paid" onPick={(row) => row === "draft"} />;
export const b = (): JSX.Element => <Table<Status> selected="paid" onPick={(row) => row === "draft"} />;
export const c = (): JSX.Element => <Select options={STATUSES} onChange={(next) => next === "draft"} />;
export const d = (): JSX.Element => Select({ options: STATUSES, onChange: (next) => next === "draft" });
`,
    },
    expected: [
      "src/use.tsx:10 owned-literal",
      "src/use.tsx:10 owned-literal",
      "src/use.tsx:11 owned-literal",
      "src/use.tsx:11 owned-literal",
      "src/use.tsx:12 owned-literal",
      "src/use.tsx:13 owned-literal",
    ],
  },
  {
    name: "an unannotated function that returns an object, a promise or its argument",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
interface View<Left, Right> { readonly left: Left; readonly right: Right; readonly list: readonly Right[] }
declare const load: () => View<Theme, Print>;
declare const fetched: () => Promise<View<Theme, Print>>;
const useView = () => { const view = load(); return { view, size: 1 }; };
const useLeft = () => ({ left: load().left, get right() { return load().right; } });
const later = async () => fetched();
const held = <Value>(value: Value) => ({ value, first: [value] });
export const a = (): boolean => { const { view } = useView(); return view.right === "dark"; };
export const b = (): boolean => useView().view.left === "dark";
export const c = (): boolean => useLeft().left === "dark" && useLeft().right === "light";
export const d = async (): Promise<boolean> => (await later()).right === "dark";
export const e = (): Promise<boolean> => later().then((view) => view.left === "dark");
export const f = (): boolean => held(load()).value.right === "dark";
export const g = (): boolean | undefined => held(load()).first[0]?.left === "dark";
`,
    },
    expected: [
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:14 owned-literal",
      "src/use.ts:15 owned-literal",
    ],
  },
  {
    name: "a spread, a type query and a collection built from a typed value",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
interface View<Left, Right> { readonly left: Left; readonly right: Right; readonly list: readonly Right[] }
export const a = (view: View<Theme, Print>): boolean => ({ ...view }).right === "dark";
export const b = (view: View<Theme, Print>, other: View<Print, Theme>): boolean => ({ ...view, ...other }).right === "dark";
export const c = (view: View<Theme, Print>, other: View<Print, Theme>): boolean => ({ ...view, right: other.right }).right === "dark";
export const d = (view: View<Theme, Print>): boolean => ((right: (typeof view)["right"]) => right === "dark")(view.right);
export const e = (view: View<Theme, Print>): boolean => new Set(view.list).has("dark");
export const f = (view: View<Theme, Print>): boolean => new Map([["a", view.left]]).get("a") === "dark";
export const g = (view: View<Theme, Print>): boolean => [...view.list].includes("dark");
export const h = (view: View<Theme, Print>): boolean => { let right: typeof view.right = view.right; return right === "dark"; };
`,
    },
    expected: [
      "src/use.ts:3 owned-literal",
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
    name: "the methods of an interface that a mapped type passes on",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
interface Base<Left, Right> { setRight(right: Right): void; each(run: (left: Left, right: Right) => unknown): void; all(): readonly Right[]; readonly extra: number }
type View = Omit<Base<Theme, Print>, "extra">;
export const a = (view: View): void => { view.setRight("dark"); };
export const b = (view: View): void => { view.each((left) => left === "dark"); };
export const c = (view: View): void => { view.each((_, right) => right === "dark"); };
export const d = (view: View): boolean => view.all().includes("dark");
`,
    },
    expected: [
      "src/use.ts:3 concept-tag",
      "src/use.ts:4 owned-literal",
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
    ],
  },
  {
    name: "generic functions, classes and promises without annotations that pass a value on",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
interface View<Left, Right> { readonly left: Left; readonly right: Right }
declare const view: View<Theme, Print>;
const wrapped = <Value>(value: Value) => ({ value });
const twice = <Value>(value: Value) => { const inner = wrapped(value); return { ...inner, all: [wrapped(inner.value)] }; };
const turned = <Left, Right>(given: View<Left, Right>) => ({ left: given.right, right: given.left });
const later = async <Value>(value: Value) => ({ value });
class Box<Value> { public constructor(private readonly value: Value) {} public get held() { return this.value; } public open() { return this.held; } public readonly read = () => this.value; }
export const a = (): boolean | undefined => twice(view).all[0]?.value.right === "dark";
export const b = (): boolean => turned(view).right === "dark" && turned(turned(view)).right === "dark";
export const c = (): boolean => new Box(view).held.left === "dark" && new Box(view).open().right === "dark" && new Box(view).read().right === "dark";
export const d = (): Promise<boolean> => Promise.all([view.left, view.right]).then(([, right]) => right === "dark");
export const e = async (): Promise<boolean> => { const [held, left] = await Promise.all([later(view.right), view.left]); return held.value === "dark" && left === "dark"; };
export const f = (right = view.right): boolean => right === "dark";
export const g = (): boolean => [view].flatMap((one) => [one.left]).includes("dark");
export const h = (other: View<Theme, Print>, first: boolean): boolean => { const one = first ? view : other; return [one].map(({ right }) => ({ right })).some(({ right }) => right === "dark"); };
`,
    },
    expected: [
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:14 owned-literal",
      "src/use.ts:15 owned-literal",
      "src/use.ts:16 owned-literal",
    ],
  },
  {
    name: "the rest of a list, a tuple or an object that a pattern takes",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
interface View<L, R> { readonly left: L; readonly right: R; readonly list: readonly R[] }
declare const entries: readonly (readonly [Theme, Print])[];
declare const trio: readonly [Theme, Theme, Print];
declare const view: View<Theme, Print>;
interface State { readonly theme: Theme; readonly print: Print }
declare const state: State;
export const a1 = (): boolean => { const [first, ...others] = entries; void first; return others.some(([, print]) => print === "dark"); };
export const a2 = (view: View<Theme, Print>): boolean => { const { left, ...rest } = view; void left; return rest.right === "dark"; };
export const a4 = ([, ...rest]: readonly View<Theme, Print>[]): boolean => rest[0]?.right === "dark";
export const a5 = (): boolean => { const [, ...rest] = trio; return rest[1] === "dark"; };
export const a6 = (): boolean => { const [, ...rest] = trio; return rest[0] === "dark"; };
export const a7 = (): boolean => { const [, ...[, third]] = trio; return third === "dark"; };
export const a8 = ({ left, ...rest }: View<Theme, Print>): boolean => rest.list.includes("dark");
export const a9 = (): boolean => { const [, ...rest] = [view.left, view.right]; return rest[0] === "dark"; };
export const e1 = (rows: State[]): boolean => rows.map(({ print, ...rest }) => rest)[0]?.theme === "dark";
export const e2 = (): boolean => { const { theme, ...rest } = state; const next = { ...rest, count: 2 }; return next.print === "dark"; };
`,
    },
    expected: [
      "src/use.ts:6 concept-tag",
      "src/use.ts:8 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:13 owned-literal",
      "src/use.ts:14 owned-literal",
      "src/use.ts:15 owned-literal",
      "src/use.ts:16 owned-literal",
      "src/use.ts:17 owned-literal",
    ],
  },
  {
    name: "the member of a union that holds the value",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
declare const take: (mode: Theme | { readonly kind: Print }) => void;
/** @hime5 z.label */
type Label = "dark" | "light";
type Mode = Theme | { readonly kind: Print };
export const h = (mode: Theme | { readonly kind: Print }): boolean => typeof mode === "string" && mode === "dark";
export const j: Theme | { readonly kind: Print } = "dark";
export const k: Theme | ((was: Print) => void) = "dark";
export const l = (): void => { take("dark"); };
export const m = (o: { readonly mode?: Theme | readonly Print[] }): boolean => o.mode === "dark";
export const n = (x: Label | { readonly kind: Print }): boolean => x === "dark";
export const o = (x: Mode): boolean => x === "dark";
`,
    },
    expected: [
      "src/use.ts:5 concept-tag",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:12 owned-literal",
    ],
  },
  {
    name: "the property that a key among the arguments names",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
interface State { readonly theme: Theme; readonly print: Print; readonly count: number; readonly items: readonly Print[] }
interface Pages<Id, Row> { readonly where: <Key extends keyof Row>(key: Key, value: Row[Key]) => readonly Row[] }
interface Page { readonly id: Theme; readonly kind: Print }
declare const state: State;
declare const given: Print;
declare const set: <K extends keyof State>(key: K, value: State[K]) => void;
declare class Store { set<K extends keyof State>(key: K, value: State[K]): void; get<K extends keyof State>(key: K): State[K]; on<K extends keyof State>(key: K, run: (value: State[K]) => unknown): void }
declare const store: Store;
declare const pick: <T, K extends keyof T>(given: T, key: K) => T[K];
/** @hime5 z.key */
const KEY = "theme";
export const p = (): void => { set("theme", "dark"); };
export const q = (): void => { set("print", "dark"); };
export const r = (): void => { store.set("print", "dark"); };
export const s = (): boolean => store.get("theme") === "dark";
export const t = (): boolean => pick(state, "theme") === "dark";
export const u = (): number => { switch (store.get("print")) { case "dark": return 1; case "light": return 2; default: return 0; } };
export const v = (): boolean => state[KEY] === "dark";
export const w = (): void => { store.on("theme", (value) => value === "dark"); };
export const x = (): boolean => store.get("items").includes("dark");
export const x2 = (): void => { set(KEY, "dark"); };
export const y = (pages: Pages<Theme, Page>): unknown => pages.where("kind", "dark");
export const z = (pages: Pages<Theme, Page>): unknown => pages.where("kind", given)[0]?.id === "dark";
export const d4 = (row: { theme: Theme; print: Print }, key: "theme"): boolean => row[key] === "dark";
`,
    },
    expected: [
      "src/use.ts:2 concept-tag",
      "src/use.ts:4 concept-tag",
      "src/use.ts:13 owned-literal",
      "src/use.ts:14 owned-literal",
      "src/use.ts:15 owned-literal",
      "src/use.ts:16 owned-literal",
      "src/use.ts:17 owned-literal",
      "src/use.ts:18 owned-literal",
      "src/use.ts:18 owned-literal",
      "src/use.ts:19 owned-literal",
      "src/use.ts:20 owned-literal",
      "src/use.ts:21 owned-literal",
      "src/use.ts:22 owned-literal",
      "src/use.ts:23 owned-literal",
      "src/use.ts:24 owned-literal",
      "src/use.ts:25 owned-literal",
    ],
  },
  {
    name: "a callback whose call gets its type from the place, and an assignment that gives its value back",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
declare const box: <V>(run: (set: (value: V) => void) => void) => { readonly value: V };
declare const given: Print;
const ask = () => new Promise<Print>((resolve) => { resolve(given); });
export const b1 = async (): Promise<Print> => { return await new Promise((resolve, reject) => { setTimeout(() => { if (given) { reject(new Error("x")); } else { resolve("dark"); } }); }); };
export const b2 = (): Promise<Theme> => new Promise((resolve) => { resolve("dark"); });
export const b3: { readonly value: Print } = box((set) => { set("dark"); });
export const c1 = async (): Promise<boolean> => (await ask()) === "dark";
export const c2 = (): Promise<boolean> => ask().then((print) => print === "dark");
export const d1 = (by: Partial<Record<Theme, Print[]>>, id: Theme): void => { (by[id] ??= []).push("dark"); };
export const d2 = (by: Partial<Record<Theme, Print[]>>, id: Theme): void => { (by[id] = by[id] ?? []).push("dark"); };
export const d3 = (by: Partial<Record<Theme, Print[]>>, id: Theme): boolean => { const held = (by[id] ??= []); held.push("dark"); return held[0] === "dark"; };
`,
    },
    expected: [
      "src/use.ts:5 owned-literal",
      "src/use.ts:6 owned-literal",
      "src/use.ts:7 owned-literal",
      "src/use.ts:8 owned-literal",
      "src/use.ts:9 owned-literal",
      "src/use.ts:10 owned-literal",
      "src/use.ts:11 owned-literal",
      "src/use.ts:12 owned-literal",
      "src/use.ts:12 owned-literal",
    ],
  },
  {
    name: "types that name a property of themselves",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
interface Loop<T, U> { readonly next: Partial<Loop<U, string>> | Loop<T, string>["next"]; readonly value: T }
type Turn<T, U> = Loop<Loop<Partial<Turn<T, Theme>>, readonly U[]>["next"], readonly (Print | T)[]>;
type Same<T> = { readonly next: Same<T>["next"]; readonly value: T };
declare const take: <X, Y>(given: X, loop: Partial<Loop<Loop<Y, Y>, readonly [string, ...Theme[]]>>) => readonly Promise<Print>[];
export const a = take(Promise.resolve(1), { next: { value: "dark" } });
export const b = (turn: Turn<Theme, Print>): boolean => turn.next.value === "dark";
export const c = (same: Same<Theme>): boolean => same.next === "dark" || same.value === "dark";
`,
    },
    expected: ["src/use.ts:6 concept-tag", "src/use.ts:8 owned-literal"],
  },
];

/** @hime5 hime5.test.type-arguments.type-part-cases */
export const TYPE_PART_CASES: readonly JudgementCase[] = [
  {
    name: "the rest of a list that names its parts",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
/** @hime5 a.sheet */
type Sheet = readonly [Theme, Print];
type Trio = readonly [theme: Theme, other: Theme, print: Print];
export const a1 = ([, ...rest]: Sheet): boolean => rest[0] === "dark";
export const a2 = (t: Trio): boolean => { const [, ...rest] = t; return rest[1] === "dark"; };
export const a3 = (t: Trio): boolean => { const [, ...[, third]] = t; return third === "dark"; };
`,
    },
    expected: [
      "src/use.ts:4 concept-tag Trio is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/use.ts:5 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:7 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "types that map the keys of another",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
/** @hime5 z.choices */
interface Choices { readonly theme: Theme; readonly print: Print; readonly size: number }
/** @hime5 z.setters */
type Setters = { readonly [Name in keyof Choices]: (value: Choices[Name]) => void };
export const b1 = (setters: Setters): void => { setters.print("dark"); };
export const b2 = (setters: Setters): void => { setters.theme("dark"); };
export const b3: Setters = {
  theme: (theme) => { void (theme === "dark"); },
  print: (print) => { void (print === "dark"); },
  size: (size) => { void size; },
};
type Handlers<Events> = { readonly [Name in keyof Events]?: (was: Events, value: Events[Name]) => Events };
export const b4: Handlers<Choices> = { print: (was, value) => value === "dark" ? was : was };
type Cells<V> = { readonly [Name in keyof V]: { readonly value: V[Name]; readonly name: Name } };
export const b5 = (cells: Cells<Choices>): boolean => cells.print.value === "dark";
export const b6: Pick<Cells<Choices>, "theme"> = { theme: { value: "dark", name: "theme" } };
type Table = { readonly [T in Theme]: { readonly id: T; readonly print: Print } };
export const b7 = (table: Table): boolean => table.dark.id === "dark";
export const b8 = (table: Table): boolean => table.dark.print === "dark";
`,
    },
    expected: [
      'src/use.ts:6 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:7 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:9 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:10 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:14 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:16 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:17 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      "src/use.ts:18 concept-tag Table is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/use.ts:20 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "values found through one of several keys",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
/** @hime5 z.choices */
interface Choices { readonly theme: Theme; readonly print: Print; readonly size: number }
/** @hime5 a.sheet */
type Sheet = readonly [Theme, Print];
type Trio = readonly [theme: Theme, other: Theme, print: Print];
export const c1 = (value: Choices["theme" | "print"]): boolean => value === "dark";
export const c2 = (value: Choices[keyof Choices]): boolean => value === "dark";
export const c3 = (values: Choices, key: keyof Choices): boolean => values[key] === "dark";
/** @hime5 z.change */
type Change = { readonly [Name in keyof Choices]: { readonly name: Name; readonly to: Choices[Name] } }[keyof Choices];
export const c4: Change = { name: "print", to: "dark" };
export const c5 = (change: Change): boolean => change.name !== "size" && change.to === "dark";
type ChangeOf<V> = { readonly [Name in keyof V]: { readonly name: Name; readonly to: V[Name] } }[keyof V];
export const c6: ChangeOf<Choices> = { name: "theme", to: "dark" };
export const c7 = (sheet: Sheet[1]): boolean => sheet === "dark";
export const c8: Trio[2] = "dark";
`,
    },
    expected: [
      "src/use.ts:6 concept-tag Trio is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/use.ts:7 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5, o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:8 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5, o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:9 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5, o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:12 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:13 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5, o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:15 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:16 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:17 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "places that take any element of a list",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
/** @hime5 a.sheet */
type Sheet = readonly [Theme, Print];
export const d1 = (sheet: Sheet): boolean => { for (const each of sheet) { if (each === "dark") return true; } return false; };
export const d2 = (theme: Theme, print: Print): boolean => [theme, print].includes("dark");
export const d3 = (theme: Theme, print: Print): boolean => [{ name: "a", value: theme }, { name: "b", value: print }].some((row) => row.value === "dark");
export const d4 = (value: Sheet[number]): boolean => value === "dark";
export const d5 = (theme: Theme, print: Print): boolean => { const list = [theme, print] as const; return list[0] === "dark"; };
export const d6 = (theme: Theme, print: Print): boolean => { const list = [theme, print] as const; return list[1] === "dark"; };
export const d7 = (theme: Theme): boolean => [theme, "light" as Theme].includes("dark");
export const d8 = (sheet: Sheet): boolean => sheet.some((each) => each === "dark");
`,
    },
    expected: [
      'src/use.ts:4 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2, o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:5 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2, o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2, o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:7 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2, o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:8 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:9 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:10 owned-literal "light" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:10 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:11 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "values that yield gives back",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
export function* e1(): Generator<Theme, void, Print> { const print = yield "light" as Theme; if (print === "dark") { return; } }
export function* e2(): Generator<Theme, void, Print> { yield "dark"; }
class Flow { 
  *go(): Generator<number, void, Print> { const print = yield 1; if (print === "dark") { return; } }
  async *run(): AsyncGenerator<Theme, void, Print> { if ((yield "light" as Theme) === "dark") { return; } }
}
export { Flow };
`,
    },
    expected: [
      'src/use.ts:2 owned-literal "light" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:2 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:3 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:5 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "light" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "templates with a tag",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
interface View<L, R> { readonly left: L; readonly right: R }
declare const themeOf: (parts: TemplateStringsArray) => Theme;
declare const sql: <Row>(parts: TemplateStringsArray, ...given: unknown[]) => { readonly row: Row };
declare const mark: (parts: TemplateStringsArray, theme: Theme, print: Print) => string;
declare const wrap: <V>(parts: TemplateStringsArray, value: V) => { readonly value: V };
export const f1 = (): boolean => themeOf\`x\` === "dark";
export const f2 = (): boolean => sql<Print>\`select \${1}\`.row === "dark";
export const f3 = (): boolean => sql<View<Theme, Print>>\`select\`.row.right === "dark";
export const f4 = (theme: Theme): string => mark\`a\${theme}b\${"dark"}\`;
export const f5 = (print: Print): string => mark\`a\${"dark"}b\${print}\`;
export const f6 = (print: Print): boolean => wrap\`a\${print}\`.value === "dark";
export const f7 = (print: Print): string => \`a\${print}b\${"dark"}\`;
`,
    },
    expected: [
      'src/use.ts:7 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:8 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:9 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:10 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:11 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:12 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "methods that return their receiver",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
declare class Column<T, N extends boolean> { readonly _: { readonly data: T; readonly nullable: N }; default(value: this["_"]["data"]): this; notNull(): NotNull<this>; type<V>(): Column<V, N>; unique(): this }
type NotNull<C extends Column<unknown, boolean>> = C & { readonly _: { readonly nullable: false } };
declare const text: () => Column<string, boolean>;
declare const table: <Columns extends Record<string, Column<unknown, boolean>>>(name: string, columns: Columns) => { readonly columns: Columns; readonly row: { readonly [Name in keyof Columns]: Columns[Name]["_"]["data"] } };
export const users = table("users", {
  theme: text().type<Theme>().notNull().default("dark"),
  other: text().type<Theme>().unique().default("dark"),
  print: text().type<Print>(),
});
export const g1 = (row: (typeof users)["row"]): boolean => row.theme === "dark";
export const g2 = (row: (typeof users)["row"]): boolean => row.print === "dark";
declare const field: <T extends string>(given: { readonly options: readonly T[]; readonly value: T; readonly label: string }) => T;
declare const themes: readonly Theme[];
export const g3 = (): string => field({ options: themes, value: "dark", label: "x" });
`,
    },
    expected: [
      "src/use.ts:6 concept-tag users holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/use.ts:7 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:8 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:11 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:12 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:15 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "what a generator returns",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
export async function* a1(print: Print): AsyncGenerator<Theme, Print> { yield "dark"; return print; }
export async function* a2(theme: Theme): AsyncGenerator<Theme, Print> { yield theme; return "light"; }
export function* a3(theme: Theme): Generator<Theme, Print> { yield theme; return "light"; }
export async function* a4(): AsyncGenerator<{ readonly theme: Theme }, { readonly theme: Print }> { return { theme: "light" }; }
export const a5 = async (): Promise<Print> => "light";
`,
    },
    expected: [
      'src/use.ts:2 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:3 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:4 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:5 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "a default whose parameter takes its type from the place",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
type Notice = (message: string, theme?: Theme) => void;
export const b1: Notice = (message, theme = "dark") => { void message; void theme; };
interface Api { paint(print?: Print): void }
export const b2: Api = { paint(print = "dark") { void print; } };
declare const on: (run: (print?: Print) => void) => void;
on((print = "dark") => { void print; });
declare const each: <V>(all: readonly V[], run: (value?: V) => void) => void;
export const b3 = (all: readonly Print[]): void => { each(all, (print = "dark") => { void print; }); };
`,
    },
    expected: [
      "src/use.ts:2 concept-tag Notice is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/use.ts:3 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      "src/use.ts:4 concept-tag Api is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/use.ts:5 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:7 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:9 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "a default inside a destructured property",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
interface Props { readonly list?: { readonly print?: Print; readonly theme?: Theme; readonly name?: string } }
export const c1 = ({ list: { print = "dark", name } = {} }: Props): unknown => [print, name];
export const c2 = (props: Props): unknown => { const { list: { theme = "dark" } = {} } = props; return theme; };
export const c3 = (all: readonly Props[]): unknown => all.map(({ list: { print = "dark" } = {} }) => print);
export const c4 = (all: readonly Props[]): void => { for (const { list: { print = "dark" } = {} } of all) { void print; } };
export const c5 = (all: readonly NonNullable<Props["list"]>[]): unknown => { const [{ print = "dark" } = {}] = all; return print; };
export const c6 = ([{ print = "dark" }]: readonly [NonNullable<Props["list"]>]): unknown => print;
export const c7 = ([print = "dark"]: readonly Print[]): unknown => print;
export const c8 = (props: NonNullable<Props["list"]>): unknown => { let print: Print | undefined; ({ print = "dark" } = props); return print; };
export const c9 = (props: NonNullable<Props["list"]>): unknown => { let held: Print | undefined; ({ print: held = "dark" } = props); return held; };
export const c10 = (props: readonly Print[]): unknown => { let held: Print | undefined; [held = "dark"] = props; return held; };
`,
    },
    expected: [
      "src/use.ts:2 concept-tag Props is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/use.ts:3 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:4 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:5 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:7 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:8 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:9 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:10 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:11 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:12 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "an assignment that is compared",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
export const e1 = (held: { print?: Print }, next: () => Print): boolean => { const print = (held.print ??= next()); return print === "dark"; };
export const e2 = (memo: Partial<Record<Theme, Print>>, theme: Theme, run: (theme: Theme) => Print): boolean => (memo[theme] ??= run(theme)) === "dark";
export const e3 = (memo: Record<string, Print>, id: string, run: () => Print): boolean => (memo[id] ??= run()) === "dark";
export const e4 = (held: { print?: Print }, next: Print): boolean => (held.print = next) === "dark";
export const e5 = (next: () => Print): boolean => { let held: string; return (held = next()) === "dark"; };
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
    name: "a generator that hands over to another",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
declare const pages: () => Generator<Theme, Print, void>;
declare const later: () => AsyncGenerator<Theme, Print, void>;
export function* f1(): Generator<Theme, number, void> { const last = yield* pages(); return last === "dark" ? 1 : 2; }
export async function* f2(): AsyncGenerator<Theme, number, void> { const last = yield* later(); return last === "dark" ? 1 : 2; }
export async function* f3(): AsyncGenerator<Theme, number, void> { return (yield* later()) === "dark" ? 1 : 2; }
`,
    },
    expected: [
      'src/use.ts:4 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:5 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "a choice given to a union whose members hold different sets",
    files: {
      "src/o.ts": `/** @hime5 o.levels */
export const LEVELS = ["debug", "info", "warn"] as const;
export type Level = (typeof LEVELS)[number];
/** @hime5 o.sizes */
export const SIZES = ["small", "large"] as const;
export type Size = (typeof SIZES)[number];
/** @hime5 o.clause */
export type Clause = { readonly operator: Size; readonly parameters: readonly string[] } | { readonly operator: Level; readonly condition: string };
`,
      "src/u.ts": `import type { Clause } from "./o.ts";
export const clause = (loud: boolean): Clause => ({ operator: loud ? "warn" : "info", condition: "x" });
export const plain = (): Clause => ({ operator: "warn", condition: "x" });
declare const put: (clause: Clause) => void;
export const c = (loud: boolean): void => { put({ condition: "x", operator: loud ? "warn" : "info" }); };
`,
    },
    expected: [
      'src/u.ts:2 owned-literal "warn" is a value of o.levels (LEVELS) at src/o.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/u.ts:2 owned-literal "info" is a value of o.levels (LEVELS) at src/o.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/u.ts:3 owned-literal "warn" is a value of o.levels (LEVELS) at src/o.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/u.ts:5 owned-literal "warn" is a value of o.levels (LEVELS) at src/o.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/u.ts:5 owned-literal "info" is a value of o.levels (LEVELS) at src/o.ts:2. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
];
