import type { JudgementCase } from "./judgement.test.fixture.ts";

/** @hime5 hime5.test.copies.order-status */
const ORDER_STATUS = `/** @hime5 order.status */
export const ORDER_STATUSES = ["draft", "published", "archived"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
`;

/** @hime5 hime5.test.copies.tag-message-cases */
export const TAG_MESSAGE_CASES: readonly JudgementCase[] = [
  {
    name: "a statement of two constants, a split block and a name without words",
    files: {
      "src/a.ts": `export const LEFT = 1, RIGHT = 2;
export const _ = 3;
/** @internal */ /** y */ export const GAP = 4;
`,
    },
    expected: [
      "src/a.ts:1 concept-tag LEFT holds a value, so it names a concept. Its statement declares more than one constant, so one JSDoc block cannot name each of them. Declare it in a statement of its own, and write /** @hime5 <concept-id> */ on the line above it.",
      "src/a.ts:1 concept-tag RIGHT holds a value, so it names a concept. Its statement declares more than one constant, so one JSDoc block cannot name each of them. Declare it in a statement of its own, and write /** @hime5 <concept-id> */ on the line above it.",
      "src/a.ts:2 concept-tag _ holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
      "src/a.ts:3 concept-tag GAP holds a value, so it names a concept. Its JSDoc is split across multiple blocks. Put everything in a single JSDoc block, with @hime5 <concept-id> on a line of its own.",
    ],
  },
  {
    name: "a tag that cannot stand as it is written",
    files: {
      "src/a.ts": `/** {@link foo */
export const WIDTH = 3;
/** @hime5 a.sizes */
export const SIZES = ["small", "large"] as const;
/** @hime5 a.copied-sizes */
export const COPIED = [...SIZES] as const;
/**
 * @hime5 a.height
 * @hime5 a.depth
 */
export const HEIGHT = 4;
/** @hime5 a.shirts the sizes of a shirt */
export const SHIRTS = ["small", "large"] as const;
/** @hime5 */
export const LENGTH = 5;
/** @hime5 a.measured */
export const measured = (): number => 6;
`,
    },
    expected: [
      "src/a.ts:2 concept-tag WIDTH holds a value, so it names a concept. Its JSDoc leaves a code fence or an inline tag open, so a tag below it is read as text. Close it, and write @hime5 <concept-id> on a line of its own in the same block.",
      "src/a.ts:6 concept-tag COPIED is derived from an existing concept or library type, so it does not define a new concept. Remove the @hime5 tag from the constant.",
      "src/a.ts:11 concept-tag HEIGHT has more than one @hime5 tag, so it names more than one concept. Keep one id.",
      "src/a.ts:13 concept-tag The concept tag of SHIRTS has a description. Write /** @hime5 <concept-id> */ with nothing after the id, and let the id name what the value means.",
      "src/a.ts:15 owner-annotation @hime5 needs a concept id.",
      "src/a.ts:17 concept-tag measured holds a function or a class, so it is not a concept. Remove the @hime5 tag from the constant.",
    ],
  },
  {
    name: "a declaration whose generated id is taken",
    files: {
      "src/a.ts": `export const pageSize = 10;
export const PAGE_SIZE = 20;
`,
    },
    expected: [
      "src/a.ts:1 concept-tag pageSize holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
      "src/a.ts:2 concept-tag PAGE_SIZE holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it. The id fixture.a.page-size is already defined, so choose another.",
    ],
  },
  {
    name: "a copy, which passes under a concept of its own",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/a.ts": `export const COPY = ["draft", "published", "archived"] as const;
/** @hime5 a.tagged-copy */
export const TAGGED_COPY = ["draft", "published", "archived"] as const;
`,
      "src/rules/alpha-check.ts": `/** @hime5 alpha.name */
export const ALPHA = "alpha-check";
`,
      "src/rules/beta-check.ts": `/** @hime5 beta.name */
export const BETA = "beta-check";
`,
      "src/list.ts": `export const PLAIN = ["alpha-check", "beta-check"] as const;
`,
      "src/tagged-list.ts": `/** @hime5 list.checks */
export const CHECKS = ["alpha-check", "beta-check"] as const;
`,
      "src/kept-list.ts": `/** @hime5 list.kept-checks */
export const KEPT = ["alpha-check", "beta-check"] as const;
`,
    },
    expected: [
      'src/a.ts:1 owner-value-set The values "archived" | "draft" | "published" are owned by a.tagged-copy (TAGGED_COPY) at src/a.ts:3, order.status (ORDER_STATUSES) at src/status.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/kept-list.ts:2 hand-written-names The names "alpha-check" | "beta-check" are listed by hand, but "alpha-check" | "beta-check" are each written in another module (src/rules/alpha-check.ts, src/rules/beta-check.ts). Build this list from them, or write it as a type with an @hime5 id and give those values that type, so that adding one does not mean editing two places.',
      'src/list.ts:1 owner-value-set The values "alpha-check" | "beta-check" are owned by list.kept-checks (KEPT) at src/kept-list.ts:2, list.checks (CHECKS) at src/tagged-list.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/tagged-list.ts:2 hand-written-names The names "alpha-check" | "beta-check" are listed by hand, but "alpha-check" | "beta-check" are each written in another module (src/rules/alpha-check.ts, src/rules/beta-check.ts). Build this list from them, or write it as a type with an @hime5 id and give those values that type, so that adding one does not mean editing two places.',
    ],
  },
  {
    name: "an extension of an owner and of a tagged type",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/a.ts": `import type { OrderStatus } from "./status.ts";
export type Stored = OrderStatus | "deleted";
/** @hime5 a.phase */
export type Phase = "opening" | "closing";
export type LongPhase = Phase | "paused";
`,
    },
    expected: [
      'src/a.ts:2 owner-extension This set adds "deleted" to order.status (ORDER_STATUSES) at src/status.ts:2. Add the values to the owner, or write the wider set as a constant that spreads the owner and has an @hime5 tag of its own, and derive every type from that constant. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.',
      'src/a.ts:5 owner-extension This set adds "paused" to a.phase (Phase) at src/a.ts:4. Add the values to that type. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.',
    ],
  },
];

/** @hime5 hime5.test.copies.copy-cases */
export const COPY_CASES: readonly JudgementCase[] = [
  {
    name: "the sets and lists that the type of the constant widens",
    files: {
      "src/status.ts": ORDER_STATUS,
      "src/a.ts": `/** @hime5 a.tools */
export const TOOLS: ReadonlySet<string> = new Set(["write-file", "edit-file"]);
/** @hime5 a.levels */
export const LEVELS = Object.freeze(["low-level", "top-level"]);
`,
      "src/b.ts": `import { ORDER_STATUSES } from "./status.ts";
export const TYPED = new Set<string>(["write-file", "edit-file"]);
export const LISTED: readonly string[] = ["low-level", "top-level"];
export const PART: readonly string[] = ["draft", "published"];
export const WIDER: readonly string[] = ["draft", "published", "archived", "deleted"];
export const BUILT: readonly string[] = [...ORDER_STATUSES, "deleted"];
export const MIXED: readonly string[] = ["draft", String(1)];
`,
      "src/b.test.ts": `export const EXPECTED = ["draft", "published"];
`,
    },
    expected: [
      'src/b.test.ts:1 owner-value-set The values "draft" | "published" are owned by order.status (ORDER_STATUSES) at src/status.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/b.ts:2 owner-value-set The values "write-file" | "edit-file" are owned by a.tools (TOOLS) at src/a.ts:2. Derive this set from the owner instead of restating it. The type of the owner does not hold its values, so write the owner `as const` without a wider annotation when a type needs them. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/b.ts:3 owner-value-set The values "low-level" | "top-level" are owned by a.levels (LEVELS) at src/a.ts:4. Derive this set from the owner instead of restating it. The type of the owner does not hold its values, so write the owner `as const` without a wider annotation when a type needs them. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/b.ts:4 owner-value-set The values "draft" | "published" are owned by order.status (ORDER_STATUSES) at src/status.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/b.ts:5 owner-extension This set adds "deleted" to order.status (ORDER_STATUSES) at src/status.ts:2. Add the values to the owner, or write the wider set as a constant that spreads the owner and has an @hime5 tag of its own, and derive every type from that constant. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      "src/b.ts:6 concept-tag BUILT holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
      "src/b.ts:7 concept-tag MIXED holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
    ],
  },
  {
    name: "a set that two owners hold together, a set of a tagged type, and two untagged sets",
    files: {
      "src/owners.ts": `/** @hime5 shop.cap */
export const CAPS = ["small", "medium"] as const;
/** @hime5 shop.hat */
export const HATS = ["small", "large"] as const;
/** @hime5 css.media */
export type Css = "light" | "dark";
/** @hime5 grid.columns */
export const COLUMNS = [1, 2, 3] as const;
`,
      "src/a.ts": `export type Size = "small" | "medium" | "large";
export type Other = "light" | "dark";
/** @hime5 a.counts */
export const COUNTS = [7, 8] as const;
export const SPANS = [1, 2, 3] as const;
export type Plain = "open" | "closed";
`,
      "src/b.ts": `export type Same = "closed" | "open";
`,
    },
    expected: [
      "src/a.ts:1 owner-extension This set holds the values of shop.cap (CAPS) at src/owners.ts:2, shop.hat (HATS) at src/owners.ts:4 together. Build this set from those owners instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.",
      'src/a.ts:2 duplicate-value-set The values "dark" | "light" are the values of css.media at src/owners.ts:6. Derive this set from it instead of writing the values again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      "src/a.ts:5 duplicate-value-set The values 1 | 2 | 3 are the values of grid.columns at src/owners.ts:8. Derive this set from it instead of writing the values again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.",
      'src/a.ts:6 duplicate-value-set The values "closed" | "open" are also declared at src/b.ts:1. Register one owner with /** @hime5 <concept> */ and derive the others from it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/b.ts:1 duplicate-value-set The values "closed" | "open" are also declared at src/a.ts:6. Register one owner with /** @hime5 <concept> */ and derive the others from it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "the constants that hold a text of another constant",
    files: {
      "src/a.ts": `/** @hime5 a.api */
export const API = "https://api.example.com/v4";
/** @hime5 a.comma */
export const COMMA = ",";
/** @hime5 a.limit */
export const LIMIT = 4;
`,
      "src/b.ts": `/** @hime5 b.api */
export const ENDPOINT = \`https://api.example.com/v4\`;
/** @hime5 b.separator */
export const SEPARATOR = ",";
/** @hime5 b.retries */
export const RETRIES = 4;
export const MIRROR = "https://api.example.com/v4";
`,
      "src/b.test.ts": `/** @hime5 b.test.api */
const API = "https://api.example.com/v4";
export const same = API === "https://api.example.com/v4";
`,
    },
    expected: [
      "src/b.test.ts:3 concept-tag same holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/b.ts:7 duplicate-text "https://api.example.com/v4" is already the value of a.api (API) at src/a.ts:2. Import that constant instead of declaring the text again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "the types that only rename another",
    files: {
      "node_modules/sorter/package.json": '{"name":"sorter","types":"./index.d.ts"}',
      "node_modules/sorter/index.d.ts": `export type Order = "asc" | "desc";
export declare namespace Space { interface Held { readonly id: string; } }
`,
      "src/a.ts": `import type { Order, Space } from "sorter";
export type Mine = Order;
export type Held = Space.Held;
export type Direct = import("sorter").Order;
/** @hime5 a.tagged */
export type Tagged = Order;
/** @hime5 a.page */
export interface Page { readonly at: number; readonly size: number }
export type Sheet = (Page);
export type List<Item> = ReadonlyArray<Item>;
export type Texts = ReadonlyArray<string>;
export type Swapped<Key extends string, Held> = Record<Key, Held>;
export type Part = Pick<Page, "at">;
export type Size = Page["size"];
export type Maybe = Page | undefined;
export type { Order } from "sorter";
`,
      "src/a.test.ts": `import type { Page } from "./a.ts";
export type Given = Page;
`,
    },
    expected: [
      "src/a.test.ts:2 renamed-type Given only gives Page another name. Write Page where Given is used, and remove Given.",
      "src/a.ts:2 renamed-type Mine only gives Order another name. Write Order where Mine is used, and remove Mine.",
      "src/a.ts:3 renamed-type Held only gives Space.Held another name. Write Space.Held where Held is used, and remove Held.",
      'src/a.ts:4 renamed-type Direct only gives import("sorter").Order another name. Write import("sorter").Order where Direct is used, and remove Direct.',
      "src/a.ts:6 renamed-type Tagged only gives Order another name. Write Order where Tagged is used, and remove Tagged.",
      "src/a.ts:9 renamed-type Sheet only gives Page another name. Write Page where Sheet is used, and remove Sheet.",
      "src/a.ts:10 renamed-type List only gives ReadonlyArray<Item> another name. Write ReadonlyArray<Item> where List is used, and remove List.",
      "src/a.ts:11 concept-tag Texts is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      "src/a.ts:12 renamed-type Swapped only gives Record<Key, Held> another name. Write Record<Key, Held> where Swapped is used, and remove Swapped.",
      "src/a.ts:15 concept-tag Maybe is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
    ],
  },
  {
    name: "a copy of an owner that its package does not export",
    files: {
      "node_modules/sorter/package.json": '{"name":"sorter","types":"./index.d.ts"}',
      "node_modules/sorter/index.d.ts": `/** @hime5 sorter.markers */
declare const MARKERS: readonly ["Cargo.toml", "pom.xml"];
/** @hime5 sorter.modes */
declare const MODES: readonly ["fast-mode", "slow-mode"];
export declare const modes: () => typeof MODES;
export {};
`,
      "src/a.ts": `import {} from "sorter";
export const FILES = ["Cargo.toml", "pom.xml"] as const;
export const MODES = ["fast-mode", "slow-mode"] as const;
`,
    },
    expected: [
      'src/a.ts:2 owner-value-set The values "Cargo.toml" | "pom.xml" are owned by sorter.markers (MARKERS) at node_modules/sorter/index.d.ts:2. The package does not export them. Let the package export the owner and derive this set from it. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/a.ts:3 owner-value-set The values "fast-mode" | "slow-mode" are owned by sorter.modes (MODES) at node_modules/sorter/index.d.ts:4. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "a copy inside a collection, beside one that has an id of its own",
    files: {
      "src/owner.ts": `/** @hime5 o.ways */
export const WAYS = ["up", "down"] as const;
`,
      "src/copies.ts": `export const FROZEN = Object.freeze(["up", "down"] as const);
export const HELD = new Set(["up", "down"] as const);
export const TYPED: readonly ("up" | "down")[] = ["up", "down"];
export const CAST = ["up", "down"] as readonly ("up" | "down")[];
export type Listed = readonly ("up" | "down")[];
export type Wrapped = ("up" | "down");
export type Gathered = ReadonlySet<"up" | "down">;
`,
      "src/others.ts": `/** @hime5 p.frozen */
export const FROZEN = Object.freeze(["up", "down"] as const);
/** @hime5 p.typed */
export const TYPED: readonly ("up" | "down")[] = ["up", "down"];
/** @hime5 p.listed */
export type Listed = readonly ("up" | "down")[];
/** @hime5 p.wrapped */
export type Wrapped = ("up" | "down");
/** @hime5 p.gathered */
export type Gathered = ReadonlySet<"up" | "down">;
`,
      "src/left.ts": `export const HANDS = new Set(["left", "right"] as const);
`,
      "src/right.ts": `export const SIDES = Object.freeze(["left", "right"] as const);
`,
    },
    expected: [
      'src/copies.ts:1 owner-value-set The values "down" | "up" are owned by p.frozen (FROZEN) at src/others.ts:2, p.typed (TYPED) at src/others.ts:4, o.ways (WAYS) at src/owner.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/copies.ts:2 owner-value-set The values "down" | "up" are owned by p.frozen (FROZEN) at src/others.ts:2, p.typed (TYPED) at src/others.ts:4, o.ways (WAYS) at src/owner.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/copies.ts:3 owner-value-set The values "down" | "up" are owned by p.frozen (FROZEN) at src/others.ts:2, p.typed (TYPED) at src/others.ts:4, o.ways (WAYS) at src/owner.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/copies.ts:4 owner-value-set The values "down" | "up" are owned by p.frozen (FROZEN) at src/others.ts:2, p.typed (TYPED) at src/others.ts:4, o.ways (WAYS) at src/owner.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/copies.ts:5 owner-value-set The values "down" | "up" are owned by p.frozen (FROZEN) at src/others.ts:2, p.typed (TYPED) at src/others.ts:4, o.ways (WAYS) at src/owner.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/copies.ts:6 owner-value-set The values "down" | "up" are owned by p.frozen (FROZEN) at src/others.ts:2, p.typed (TYPED) at src/others.ts:4, o.ways (WAYS) at src/owner.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/copies.ts:7 owner-value-set The values "down" | "up" are owned by p.frozen (FROZEN) at src/others.ts:2, p.typed (TYPED) at src/others.ts:4, o.ways (WAYS) at src/owner.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/left.ts:1 duplicate-value-set The values "left" | "right" are also declared at src/right.ts:1. Register one owner with /** @hime5 <concept> */ and derive the others from it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/right.ts:1 duplicate-value-set The values "left" | "right" are also declared at src/left.ts:1. Register one owner with /** @hime5 <concept> */ and derive the others from it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "a set without a tag that is a part of a wider one",
    files: {
      "src/cart.ts": `export type CartStatus = "waiting" | "paid";
`,
      "src/order.ts": `export const ORDER = { waiting: "waiting", paid: "paid", shipped: "shipped" } as const;
`,
    },
    expected: [
      "src/cart.ts:1 concept-tag CartStatus is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it. The set at src/order.ts:1 holds its values, so derive it from that set, or choose the id by hand when it is another concept.",
      "src/order.ts:1 concept-tag ORDER holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
    ],
  },
  {
    name: "a set without a tag that a set reported for another reason holds",
    files: {
      "src/mail.ts": `/** @hime5 mail.ends */
export const ENDS = ["draft", "sent"] as const;
`,
      "src/letter.ts": `export type Letter = "draft" | "queued" | "sent";
`,
      "src/open.ts": `export const OPEN = ["draft", "queued"] as const;
`,
    },
    expected: [
      'src/letter.ts:1 owner-extension This set adds "queued" to mail.ends (ENDS) at src/mail.ts:2. Add the values to the owner, or write the wider set as a constant that spreads the owner and has an @hime5 tag of its own, and derive every type from that constant. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      "src/open.ts:1 concept-tag OPEN holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it. The set at src/letter.ts:1 holds its values, so derive it from that set, or choose the id by hand when it is another concept.",
    ],
  },
  {
    name: "a set without a tag that a set built from others holds",
    files: {
      "src/rights.ts": `export const BASE = ["read", "write"] as const;
export const RIGHTS = [...BASE, "admin"] as const;
`,
      "src/access.ts": `export type Access = "read" | "write" | "admin";
`,
    },
    expected: [
      "src/access.ts:1 concept-tag Access is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it. The set at src/rights.ts:2 holds its values, so derive it from that set, or choose the id by hand when it is another concept.",
      "src/rights.ts:1 concept-tag BASE holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
      "src/rights.ts:2 concept-tag RIGHTS holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
    ],
  },
  {
    name: "copies and owners written as tuple types, Readonly types, sets and objects",
    files: {
      "src/owner.ts": `/** @hime5 o.ways */
export const WAYS = new Set(["up", "down"] as const);
`,
      "src/copies.ts": `export const COPY: readonly ["up", "down"] = ["up", "down"];
export type Both = readonly ["up", "down"];
export type Sides = Readonly<("up" | "down")[]>;
`,
      "src/others.ts": `/** @hime5 p.turns */
export const TURNS: readonly ["up", "down"] = ["up", "down"];
/** @hime5 p.moves */
export type Moves = readonly ["up", "down"];
/** @hime5 p.keys */
export type Keys = Readonly<Set<"up" | "down">>;
/** @hime5 p.labels */
export const LABELS = { left: "up", right: "down" } as const satisfies Record<
  string,
  "up" | "down"
>;
`,
    },
    expected: [
      'src/copies.ts:1 owner-value-set The values "down" | "up" are owned by p.turns (TURNS) at src/others.ts:2, p.labels (LABELS) at src/others.ts:8, o.ways (WAYS) at src/owner.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/copies.ts:2 owner-value-set The values "down" | "up" are owned by p.turns (TURNS) at src/others.ts:2, p.labels (LABELS) at src/others.ts:8, o.ways (WAYS) at src/owner.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/copies.ts:3 owner-value-set The values "down" | "up" are owned by p.turns (TURNS) at src/others.ts:2, p.labels (LABELS) at src/others.ts:8, o.ways (WAYS) at src/owner.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "an untagged copy whose file comes before the tagged set",
    files: {
      "src/a.ts": `import { BASE } from "./base.ts";
export const COPY = [...BASE, "admin"] as const;
`,
      "src/b.ts": `import { BASE } from "./base.ts";
/** @hime5 x.wide */
export const WIDE = [...BASE, "admin"] as const;
`,
      "src/base.ts": `/** @hime5 x.base */
export const BASE = ["read", "write"] as const;
`,
    },
    expected: [
      "src/a.ts:2 concept-tag COPY holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it. The set at src/b.ts:3 holds its values, so derive it from that set, or choose the id by hand when it is another concept.",
    ],
  },
  {
    name: "wider sets that are built from a part without a tag",
    files: {
      "src/a.ts": `export type Part = "left" | "right";
export const ALL: readonly (Part | "center")[] = ["left", "right", "center"];
`,
      "src/b.ts": `export const ENDS = ["first", "last"] as const;
export const go = (to: (typeof ENDS)[number] | "next"): void => void to;
`,
    },
    expected: [
      "src/a.ts:1 concept-tag Part is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      "src/b.ts:1 concept-tag ENDS holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
    ],
  },
  {
    name: "unrelated sets beside an owner's type in one type reference",
    files: {
      "src/levels.ts": `/** @hime5 o.levels */
export const LEVELS = ["debug", "info", "warn"] as const;
export type Level = (typeof LEVELS)[number];
`,
      "src/a.ts": `import type { Level } from "./levels.ts";
export const count = (by: Record<"dev" | "prod", Level>): void => void by;
/** @hime5 a.colors */
export type Colors = Readonly<Record<Level, "red" | "green">>;
`,
    },
    expected: [],
  },
  {
    name: "objects whose annotation types their values",
    files: {
      "src/levels.ts": `/** @hime5 o.levels */
export const LEVELS = ["debug", "info", "warn"] as const;
export type Level = (typeof LEVELS)[number];
`,
      "src/a.ts": `import type { Level } from "./levels.ts";
export const TYPED: Record<string, Level> = { dev: "debug", prod: "info" };
export const SPELLED: Record<string, "debug" | "info"> = { dev: "debug", prod: "info" };
/** @hime5 a.noises */
export const NOISES: Record<string, "debug" | "info" | "warn"> = { dev: "debug" };
export const SPREAD: Record<string, Level> = { ...TYPED, test: "warn" };
interface Setting { readonly at: Level | { readonly dev: Level; readonly prod: Level } }
export const SETTING: Setting = { at: { dev: "debug", prod: "info" } };
`,
    },
    expected: [
      'src/a.ts:2 owned-literal "debug" is a value of o.levels (LEVELS) at src/levels.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/a.ts:2 owned-literal "info" is a value of o.levels (LEVELS) at src/levels.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/a.ts:3 owner-value-set The values "debug" | "info" are owned by o.levels (LEVELS) at src/levels.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/a.ts:6 owned-literal "warn" is a value of o.levels (LEVELS) at src/levels.ts:2. Write it through the owner\'s binding instead of as a literal.',
      "src/a.ts:7 concept-tag Setting is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/a.ts:8 owned-literal "debug" is a value of o.levels (LEVELS) at src/levels.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/a.ts:8 owned-literal "info" is a value of o.levels (LEVELS) at src/levels.ts:2. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "tuple types whose elements are unions",
    files: {
      "src/ways.ts": `/** @hime5 x.ways */
export const WAYS = ["up", "down", "left"] as const;
`,
      "src/a.ts": `export type Turns = readonly ["up", "down" | "left"];
export const QUEUE: readonly ["up" | "down", ...("up" | "down")[]] = ["up"];
/** @hime5 a.moves */
export type Moves = readonly ["near" | "far", ...("near" | "far")[]];
`,
    },
    expected: [
      "src/a.ts:1 concept-tag Turns is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/a.ts:1 owner-value-set The values "down" | "left" are owned by x.ways (WAYS) at src/ways.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/a.ts:2 owner-value-set The values "down" | "up" are owned by x.ways (WAYS) at src/ways.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "sets that an imported conditional type filters by",
    files: {
      "src/ways.ts": `/** @hime5 x.ways */
export const WAYS = ["up", "down", "left"] as const;
export type Move = { way: "up"; by: 1 } | { way: "down"; by: 2 } | { way: "other" };
`,
      "src/filter.ts": `export type Where<Item, Way> = Item extends { way: Way } ? Item : never;
`,
      "src/a.ts": `import type { Where } from "./filter.ts";
import type { Move } from "./ways.ts";
export type Vertical = Where<Move, "up" | "down">;
export type Pairs<Item> = Extract<Item, readonly ["up", "down"]>;
`,
    },
    expected: [
      "src/a.ts:3 concept-tag Vertical is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
      "src/ways.ts:3 concept-tag Move is a type that no value derives, so it names a concept of its own. Write /** @hime5 <concept-id> */ on the line above it.",
    ],
  },
  {
    name: "names written by hand in a list that a wider owner holds",
    files: {
      "src/alpha.ts": `/** @hime5 x.alpha */
export const ALPHA = "alpha-check";
`,
      "src/beta.ts": `/** @hime5 x.beta */
export const BETA = "beta-check";
`,
      "src/checks.ts": `/** @hime5 x.checks */
export const CHECKS = ["alpha-check", "beta-check"] as const;
`,
      "src/words.ts": `/** @hime5 x.words */
export const WORDS = ["alpha-check", "beta-check", "gamma-check"] as const;
`,
    },
    expected: [
      'src/checks.ts:2 hand-written-names The names "alpha-check" | "beta-check" are listed by hand, but "alpha-check" | "beta-check" are each written in another module (src/alpha.ts, src/beta.ts). Build this list from them, or write it as a type with an @hime5 id and give those values that type, so that adding one does not mean editing two places.',
      'src/words.ts:2 hand-written-names The names "alpha-check" | "beta-check" | "gamma-check" are listed by hand, but "alpha-check" | "beta-check" are each written in another module (src/alpha.ts, src/beta.ts). Build this list from them, or write it as a type with an @hime5 id and give those values that type, so that adding one does not mean editing two places.',
    ],
  },
  {
    name: "numbers that a wider set in the same file holds",
    files: {
      "src/a.ts": `export const PORTS = [80, 443, 8080] as const;
export const SAFE_PORTS = [80, 443] as const;
`,
    },
    expected: [
      "src/a.ts:1 concept-tag PORTS holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
      "src/a.ts:2 concept-tag SAFE_PORTS holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it. The set at src/a.ts:1 holds its values, so derive it from that set, or choose the id by hand when it is another concept.",
    ],
  },
  {
    name: "tuple types whose positions mean different things",
    files: {
      "src/o.ts": `/** @hime5 o.switch */
export const SWITCH = ["on", "off"] as const;
export type Switch = (typeof SWITCH)[number];
/** @hime5 o.levels */
export const LEVELS = ["debug", "info"] as const;
export type Level = (typeof LEVELS)[number];
`,
      "src/a.ts": `import type { Level, Switch } from "./o.ts";
export const send = (command: readonly ["set", Switch]): string => command[0];
/** @hime5 a.action */
export type Action = readonly ["set", Switch];
/** @hime5 a.state */
export type State = readonly ["on" | "off", "left" | "right"];
/** @hime5 a.jobs */
export const JOBS: readonly (readonly ["dev" | "prod", Level])[] = [["dev", "debug"]];
export const queued: readonly ["on" | "off", ...rest: ("on" | "off")[]] = ["on"];
`,
    },
    expected: [
      'src/a.ts:6 owner-value-set The values "off" | "on" are owned by o.switch (SWITCH) at src/o.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/a.ts:8 owned-literal "debug" is a value of o.levels (LEVELS) at src/o.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/a.ts:9 owner-value-set The values "off" | "on" are owned by o.switch (SWITCH) at src/o.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "annotated objects inside a function",
    files: {
      "src/o.ts": `/** @hime5 o.switch */
export const SWITCH = ["on", "off"] as const;
export type Switch = (typeof SWITCH)[number];
/** @hime5 o.levels */
export const LEVELS = ["debug", "info"] as const;
export type Level = (typeof LEVELS)[number];
`,
      "src/a.ts": `import type { Level } from "./o.ts";
export const settings = (): unknown => {
  const sides: Record<string, "left" | "right"> = { a: "left", b: "right" };
  const levels: Record<string, Level> = { dev: "debug", prod: "info" };
  return [sides, levels];
};
`,
    },
    expected: [
      'src/a.ts:4 owned-literal "debug" is a value of o.levels (LEVELS) at src/o.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/a.ts:4 owned-literal "info" is a value of o.levels (LEVELS) at src/o.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "sets built from the declaration that holds their values",
    files: {
      "src/access.ts": `/** @hime5 x.access */
export type Access = "read" | "write";
`,
      "src/a.ts": `import type { Access } from "./access.ts";
export const READ: Access = "read";
export const WRITE: Access = "write";
/** @hime5 a.all */
export const ALL = [READ, WRITE, "admin"] as const;
`,
      "src/parts.ts": `/** @hime5 p.part */
export const PART = { one: "aa", two: "bb" } as const;
/** @hime5 p.head */
export const HEAD_PART = PART.one;
/** @hime5 p.order */
export const ORDER = [HEAD_PART, "bb"] as const;
`,
      "src/wider.ts": `export const PIECE = { one: "cc", two: "dd" } as const;
/** @hime5 w.head */
export const HEAD_PIECE = PIECE.one;
/** @hime5 w.order */
export const PIECES = [HEAD_PIECE, "dd", "ee"] as const;
`,
    },
    expected: [
      "src/wider.ts:1 concept-tag PIECE holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
    ],
  },
  {
    name: "values of a constant whose type spells its own set",
    files: {
      "src/a.ts": `/** @hime5 a.noises */
export const NOISES = ["on", "off"] as const;
/** @hime5 a.default-power */
export const DEFAULT_POWER: "on" | "off" = "on";
/** @hime5 a.powers */
export const POWERS: { [lamp: string]: "on" | "off" } = { desk: "on", door: "off" };
`,
    },
    expected: [],
  },
  {
    name: "tuple types that put a fixed value beside a union",
    files: {
      "src/o.ts": `/** @hime5 o.switch */
export const SWITCH = ["on", "off"] as const;
`,
      "src/a.ts": `/** @hime5 a.event */
export type Event = readonly ["turned", "on" | "off"];
/** @hime5 a.queue */
export const QUEUE: readonly (readonly ["set", "on" | "off"])[] = [["set", "on"]];
`,
    },
    expected: [
      'src/a.ts:2 owner-value-set The values "off" | "on" are owned by o.switch (SWITCH) at src/o.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/a.ts:4 owner-value-set The values "off" | "on" are owned by o.switch (SWITCH) at src/o.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "wider sets that the types of a constant spell",
    files: {
      "src/a.ts": `/** @hime5 log.shown-levels */
export const SHOWN_LEVELS = ["info", "warn"] as const satisfies readonly (
  | "debug"
  | "info"
  | "warn"
)[];
/** @hime5 app.permissions */
export const APP_PERMISSIONS = { contents: "write", metadata: "read" } as const satisfies Record<
  string,
  "admin" | "read" | "write"
>;
`,
      "src/o.ts": `/** @hime5 o.sizes */
export const SIZES = ["small", "large", "huge"] as const;
/** @hime5 o.shirts */
export const SHIRTS = ["small", "large"] as const satisfies readonly (
  | "small"
  | "large"
  | "huge"
)[];
`,
    },
    expected: [
      'src/o.ts:5 owner-value-set The values "huge" | "large" | "small" are owned by o.sizes (SIZES) at src/o.ts:2. Derive this set from the owner instead of restating it. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "texts typed by the set that they belong to",
    files: {
      "src/a.ts": `/** @hime5 a.open */
export const OPEN = "open-state";
/** @hime5 a.states */
export const STATES = { OPEN, closed: "closed-state" } as const;
/** @hime5 a.default-state */
export const DEFAULT_STATE: (typeof STATES)[keyof typeof STATES] = "open-state";
`,
      "src/profiles.ts": `/** @hime5 p.profiles */
export const PROFILES = { prod: 1, dev: 2 } as const;
/** @hime5 p.default */
export const DEFAULT_PROFILE: keyof typeof PROFILES = "prod";
/** @hime5 p.ci */
export const CI_PROFILE: keyof typeof PROFILES = "prod";
`,
    },
    expected: [
      'src/a.ts:6 owned-literal "open-state" is a value of a.states (STATES) at src/a.ts:4. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "keys of a map that is a concept of its own",
    files: {
      "src/o.ts": `/** @hime5 o.status */
export const STATUS = ["open", "closed", "void"] as const;
export type Status = (typeof STATUS)[number];
`,
      "src/a.ts": `import type { Status } from "./o.ts";
/** @hime5 door.labels */
export const DOOR_LABELS = new Map([["open", "Open"], ["closed", "Shut"]] as const);
/** @hime5 door.texts */
export const DOOR_TEXTS = new Map<Status, string>([["open", "Open"]]);
`,
    },
    expected: [
      'src/a.ts:5 owned-literal "open" is a value of o.status (STATUS) at src/o.ts:2. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "one text written with a declared type that does not name it",
    files: {
      "src/a.ts": `/** @hime5 a.path */
export type Path = \`/\${string}\`;
/** @hime5 a.users */
export const USERS = "/api/users" as Path;
export const LOGIN: Path = "/login";
export const LOGOUT = "/logout" satisfies Path;
`,
      "src/b.ts": `import type { Path } from "./a.ts";
export const MEMBERS = "/api/users" as Path;
export const SIGN_IN: Path = "/login";
export const SIGN_OUT = "/logout" satisfies Path;
`,
    },
    expected: [
      'src/b.ts:2 duplicate-text "/api/users" is already the value of a.users (USERS) at src/a.ts:4. Import that constant instead of declaring the text again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/b.ts:3 duplicate-text "/login" is already the value of LOGIN at src/a.ts:5. Import that constant instead of declaring the text again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
      'src/b.ts:4 duplicate-text "/logout" is already the value of LOGOUT at src/a.ts:6. Import that constant instead of declaring the text again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "a copied set that is also a part of a wider type",
    files: {
      "src/order.ts": `/** @hime5 shop.order-status */
export type OrderStatus = "draft" | "paid" | "shipped";
/** @hime5 shop.cart-status */
export type CartStatus = "draft" | "paid";
`,
      "src/cart.ts": `import type { OrderStatus } from "./order.ts";
export const isOpen = (status: "draft" | "paid"): boolean => status === "draft";
export const isDone = (status: OrderStatus): boolean => status === "shipped";
`,
    },
    expected: [
      'src/cart.ts:2 duplicate-value-set The values "draft" | "paid" are the values of shop.cart-status at src/order.ts:4. Derive this set from it instead of writing the values again. If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them. When it is another concept that holds the same values by chance, declare it as a constant or a type with an @hime5 id of its own.',
    ],
  },
  {
    name: "one value of a declared type written with a cast",
    files: {
      "src/order.ts": `/** @hime5 o.sort-order */
export const SORT_ORDERS = ["asc", "desc"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];
`,
      "src/a.ts": `import type { SortOrder } from "./order.ts";
/** @hime5 a.default-order */
export const DEFAULT_ORDER = "asc" as SortOrder;
/** @hime5 a.name-order */
export const NAME_ORDER = "asc" as SortOrder;
`,
    },
    expected: [
      'src/a.ts:3 owned-literal "asc" is a value of o.sort-order (SORT_ORDERS) at src/order.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/a.ts:5 owned-literal "asc" is a value of o.sort-order (SORT_ORDERS) at src/order.ts:2. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
];

/** @hime5 hime5.test.copies.keeping-package */
const KEEPING_PACKAGE = '{"name":"sorter","version":"1.1.0","types":"index.d.ts"}';

/** @hime5 hime5.test.copies.advice-cases */
export const ADVICE_CASES: readonly JudgementCase[] = [
  {
    name: "an owner that its package does not export",
    files: {
      "node_modules/sorter/package.json": KEEPING_PACKAGE,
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
  {
    name: "the variable of a loop over an element of another loop",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
export const a = (grid: readonly (readonly Theme[])[]): boolean => {
  for (const row of grid) { for (const theme of row) { if (theme === "dark") { return true; } } }
  return false;
};
export const b = (table: ReadonlyMap<Theme, Print>): boolean => {
  for (const print of table.values()) { if (print === "dark") { return true; } }
  return false;
};
export const c = (table: Record<Theme, Print>): boolean => {
  for (const print of Object.values(table)) { if (print === "dark") { return true; } }
  return false;
};
`,
    },
    expected: [
      'src/use.ts:3 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:7 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:11 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "a member inherited with the type argument of the base",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
interface Field<Value> { readonly value: Value; readonly change: (value: Value) => void }
interface Labelled<Key, Held> extends Field<Held> { readonly key: Key }
/** @hime5 u.print-field */
interface PrintField extends Labelled<Theme, Print> { readonly label: string }
export const a = ({ value, change }: PrintField): void => { if (value === "dark") { change("light"); } };
export const b = (field: PrintField): boolean => field.value === "dark";
class Store<Key, Held> { constructor(protected readonly key: Key, protected held: Held) {} public set(next: Held): void { this.held = next; } }
export class PrintStore extends Store<Theme, Print> {
  public constructor() { super("light", "dark"); }
  public darken(): void { this.set("dark"); }
  public lighten(): void { super.set("light"); }
  public isDark(): boolean { return this.held === "dark"; }
}
export const c = (store: PrintStore): void => { store.set("dark"); };
export const d = (table: ReadonlyMap<Theme, Print>): boolean => table.values().some((print) => print === "dark");
export const e = (table: ReadonlyMap<Theme, Print>): boolean => table.values().next().value === "dark";
`,
    },
    expected: [
      'src/use.ts:6 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:7 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:10 owned-literal "light" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:10 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:11 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:12 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:13 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:15 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:16 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:17 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "a property that the constructor of a generic class declares",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
class Field<Value> { constructor(public value: Value | undefined) {} }
export class PrintField extends Field<Print> {
  public isDark(): boolean { return this.value === "dark"; }
  public darken(): void { this.value = "dark"; }
}
class Pair<Left, Right> { constructor(public readonly left: Left, public readonly right: Right) {} }
export const a = (field: PrintField): boolean => field.value === "dark";
export const b = (pair: Pair<Theme, Print>): boolean => pair.right === "dark";
export const c = (right: Pair<Theme, Print>["right"]): boolean => right === "dark";
export const d: Pair<Theme, Print>["left"] = "dark";
`,
    },
    expected: [
      'src/use.ts:4 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:5 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:8 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:9 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:10 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:11 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "the argument of a function made from a callback",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
declare const memo: <Input, Output>(run: (input: Input) => Output) => (input: Input) => Output;
declare const keep: <Args extends readonly unknown[], Output>(run: (...args: Args) => Output) => (...args: Args) => Output;
declare const action: <Input, Output>(run: (input: Input) => Promise<Output>) => { readonly run: (input: Input) => Promise<Output> };
const print = (theme: Theme): Print => theme;
function paint(print: Print, theme: Theme): Theme { return print === theme ? print : theme; }
const a = memo((theme: Theme): Print => theme);
const b = memo(print);
const c = action(async (theme: Theme): Promise<Print> => theme);
const d = keep(paint);
const e = keep((print: Print, theme: Theme): string => print + theme);
export const shown = async (): Promise<boolean> => {
  if (a("dark") === "light") { return b("dark") === "light"; }
  if (d("dark", "light") === "dark") { return e("light", "dark") === "dark"; }
  return (await c.run("dark")) === "light";
};
`,
    },
    expected: [
      "src/use.ts:9 concept-tag c holds a value, so it names a concept. Write /** @hime5 <concept-id> */ on the line above it.",
      'src/use.ts:13 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:13 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:13 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:13 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:14 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:14 owned-literal "light" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:14 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:14 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:14 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:15 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:15 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "a type argument that the other arguments of a call fill",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
declare const both: <Left, Right>(left: Left, right: Right, next: Left) => Right;
declare const objects: <Left, Right>(given: { readonly left: Left; readonly right: Right; readonly next?: Left; readonly run?: (left: Left, right: Right) => unknown }) => Right;
declare const list: <Item>(items: readonly Item[], one: Item) => Item;
type Handler<Event, Rest> = (event: Event, ...rest: readonly Rest[]) => unknown;
class Pair<Left, Right> { public constructor(public readonly left: Left, public readonly right: Right) {} }
class Dyed extends Pair<Theme, Print> {}
export const a = (theme: Theme, print: Print): Print => both(theme, print, "dark");
export const b = (left: Theme, right: Print): boolean => objects({ left, right, next: "dark" }) === "light";
export const c = (left: Theme, right: Print): Print => objects({ left, right, run: (one, other) => one === "dark" || other === "light" });
export const d = (theme: Theme): Theme => list([theme], "dark");
export const e: Handler<Theme, Print> = (_, first) => first === "dark";
export const f: Handler<Theme, Print> = (_, ...rest) => rest.includes("dark");
export const g = (): readonly unknown[] => [new Pair<Theme, Print>("dark", "light"), new Dyed("dark", "light")];
`,
    },
    expected: [
      'src/use.ts:8 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:9 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:9 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:10 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:10 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:11 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:12 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:13 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:14 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:14 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:14 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:14 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
  {
    name: "the part that a method of a type alias or an iterable takes",
    files: {
      "src/owners.ts": `/** @hime5 o.themes */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** @hime5 o.prints */
export const PRINTS = ["light", "dark"] as const;
export type Print = (typeof PRINTS)[number];
`,
      "src/use.ts": `import type { Print, Theme } from "./owners.ts";
type Pair<Left, Right> = { setLeft(next: Left): void; setRight(next: Right): void; right(): Right };
class Box<Left, Right> { public constructor(public readonly left: Left, public readonly right: Right) {} }
class Half<Item> extends Box<Theme, Item> {}
declare const zip: <Left, Right>(left: Iterable<Left>, right: Iterable<Right>) => readonly { readonly left: Left; readonly right: Right }[];
export const a = (pair: Pair<Theme, Print>): void => { pair.setRight("dark"); if (pair.right() === "light") { pair.setLeft("dark"); } };
export const b = (themes: readonly Theme[], prints: ReadonlySet<Print>): unknown => zip(themes, prints).filter((pair) => pair.right === "dark" || pair.left === "light");
export const c = (): unknown => new Half<Print>("dark", "light");
`,
    },
    expected: [
      'src/use.ts:6 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:6 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:7 owned-literal "dark" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:7 owned-literal "light" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:8 owned-literal "dark" is a value of o.themes (THEMES) at src/owners.ts:2. Write it through the owner\'s binding instead of as a literal.',
      'src/use.ts:8 owned-literal "light" is a value of o.prints (PRINTS) at src/owners.ts:5. Write it through the owner\'s binding instead of as a literal.',
    ],
  },
];
