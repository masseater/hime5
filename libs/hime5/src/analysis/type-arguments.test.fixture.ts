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
];
