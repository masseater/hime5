---
name: fix-concept-findings
description: Use when the hime5 concept check (run as `vp run hime5` or through msch) fails on a TypeScript repository and its findings must be fixed - `concepts/concept-tag`, `concepts/concept-name`, `concepts/owner-annotation`, `concepts/owner-value-set`, `concepts/owner-extension`, `concepts/duplicate-value-set`, `concepts/owned-literal`, `concepts/shared-literal`, `concepts/duplicate-text`, `concepts/renamed-type`, `concepts/hand-written-names`, `concepts/library-value-set` or `concepts/library-shape` - or when deciding whether a constant or type needs a `@hime5` concept tag, which id to give it, whether to derive a list or union from an existing one, and whether two declarations with the same values are two concepts. Also use when a value list, string union or object type repeats one that already exists and must be tied back to it. For a repository that has no concept tags yet, start with <skill:@r_masseater/hime5#adopt-concept-checks>.
---

# fix-concept-findings

hime5 keeps each concept of a TypeScript repository in one place. Every finding asks one question: is this value or type a new concept, or does it restate a concept that already has an owner? Answer it for each finding before you edit, because the two answers lead to opposite fixes: a new concept gets a `@hime5` tag, and a restated one is derived from its owner and gets no tag. The check cannot tell a true answer from a false one: it lets a tagged declaration pass, and `vp run hime5 report` lists the values it shares with others. No comment exempts code from a rule.

## Setup

The rules of this package run when `hime5` in `vite.config.ts` extends `recommended()` of `@r_masseater/hime5-rules`; a rule that does not apply to the repository is turned off one by one, such as `rules: { "concepts/library-shape": "off" }`. Run the check from the repository root:

```sh
vp run hime5
```

- It prints each finding with its rule id (`concepts/concept-tag`, `concepts/owner-value-set` and so on), the source line and the message, then a summary line, and exits with code 1. With no findings it prints only the summary line and exits 0.
- It reads only the files that `git ls-files --cached --others --exclude-standard` lists, in the project of each `tsconfig.json`. Outside a Git repository it fails with the error of `git ls-files`. A file that `.gitignore` excludes is not checked, so a clean result proves nothing about it. A TypeScript file that no `tsconfig.json` reads fails the run, which names it: add it to an `include`, or to `ignores` when it is no code of the repository.
- Files that `.gitattributes` marks `linguist-generated` are skipped.

After the check passes, run `vp run hime5 report`. It exits 0 whatever it lists, and it lists what the check lets through: similar shapes, equal value sets under different concept ids, owner values written as plain literals where the expected type is not the owner's but takes all of its values and the package can import the owner, the values that a declaration with an id of its own shares with another declaration, and the constants used in more than one role.

## Core Patterns

### Tag a value or type that defines a new concept

A module-scope `const` that holds a value, and a module-scope type or interface that no value derives, each name their concept with a `@hime5 <concept-id>` tag:

```ts
/** @hime5 shop.order-status */
export const ORDER_STATUS = {
  draft: "draft",
  paid: "paid",
  shipped: "shipped",
  cancelled: "cancelled",
} as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];

/**
 * Rows on one page of the order list.
 * @hime5 shop.orders.page-size
 * @internal
 */
export const PAGE_SIZE = 25;
```

- Put every tag of the declaration in one JSDoc block, one tag per line, with a single `@hime5` line, because a declaration means one thing. `--fix` leaves a declaration whose tags are split across blocks. Nothing may follow the id, neither on the `@hime5` line nor on the line under it, so the id itself must name what the value means. Prose goes above the tag in the same block.
- An id is defined once in the repository and in the `.d.ts` files of its dependencies. Use dotted kebab-case, such as `shop.orders.page-size`.
- Effect values that only look constructible need a tag too: `Schema.Literals`, `Schema.Struct`, `Schema.Enum`, `Context.Service`, `HttpApi*`, `Rpc*`, `Toolkit` and `Workflow` constants.
- No tag goes on a function, a class (including `Schema.Class` and `Schema.TaggedError`), a generic type, or a type derived with `typeof`, `Pick`, `Omit`, `Exclude`, `Extract` or an indexed access, nor on an interface that extends one and adds no property. A type taken from a generic type filled with arguments, such as `Omit<Column<Order>, "width">`, names something new and needs a tag. A tag on a derived constant or type, or on a constant that holds a function or a class, is itself a `concept-tag` finding.
- A constant whose type annotation or `satisfies` names a type that the repository or a package declares, such as `const EMPTY_CART: readonly CartLine[] = []`, needs no tag but may carry one, unless it is a list or a set built from an owner. A type of the language such as `Date` does not count.
- An `enum` is never an owner and takes no tag, but one whose values are texts is compared with the owners like any other set.
- Only a constant that spells two or more values becomes an owner. A tagged constant with one value, such as `Schema.Literal("paid")`, is a concept but not an owner, so its value written elsewhere is no `owned-literal`. Only a second constant that holds the same text as a text constant is reported, as `duplicate-text`.
- A constant in a test file needs a tag, but it never becomes an owner, and literals in test files are never reported as owned literals.

### Derive a set from its owner

`owner-value-set` and `duplicate-value-set` mean that a list, union or schema spells values that an owner already holds. Build it from the owner, and do not tag the result:

```ts
import { Schema } from "effect";

import { ORDER_STATUS } from "./order-status.ts";
import type { OrderStatus } from "./order-status.ts";

export type ClosedStatus = Exclude<OrderStatus, "draft" | "paid">;
export type EarlyStatus = Extract<OrderStatus, "draft" | "paid">;
export const OPEN_STATUSES: readonly OrderStatus[] = [ORDER_STATUS.draft, ORDER_STATUS.paid];
export const OrderStatusSchema = Schema.Literals([ORDER_STATUS.draft, ORDER_STATUS.paid]);
export const ALL_STATUSES = Object.values(ORDER_STATUS);
```

Literals inside `Exclude<...>` and `Extract<...>` are type arguments and are not reported. With an array owner, `[...ORDER_STATUSES]` and `Schema.Literals(ORDER_STATUSES)` derive from it; with a `Schema.Literals` owner, `Schema.Literals([...OrderStatus.literals])`. When two untagged sets are equal (`duplicate-value-set`), tag one of them as the owner and derive the other from it. When the message names a concept id instead, that type or constant is the original, so derive the set from it: use the type itself, `Extract`, `Exclude` or `satisfies readonly <type>[]`, or build from the constant. A list is compared by the values it spells, so `new Set([...])`, `Object.freeze([...])` and an annotation such as `readonly string[]` change nothing.

When the message says `The package does not export them`, the owner is private to a dependency. Let that package export it if you can change the package; otherwise give the copy a concept id of its own.

hime5 compares sets across the whole repository, so a finding can name a place in a package that the current one does not depend on. Do not add a dependency between such packages only to reach the owner: move the owner into a package that all of them depend on, creating a shared package when none exists, and derive the set from it in each place.

### Write an owner's value through its binding

`owned-literal` means a literal such as `"paid"` stands where the expected type is derived from an owner, however that type is written: `(typeof ORDER_STATUSES)[number]`, `typeof Status.Type`, `Exclude<...>` and a parameter inferred from the owner count the same. The place may be a comparison, a `switch` case, `satisfies`, a declared return type, a call argument, an assignment, a default value, the right side of `??`, a JSX attribute, or the initializer of an annotated constant or property, also inside an array or object there. Name the value through the owner:

```ts
import { ORDER_STATUS } from "./order-status.ts";
import type { OrderStatus } from "./order-status.ts";

export const isClosed = (status: OrderStatus): boolean =>
  status === ORDER_STATUS.shipped || status === ORDER_STATUS.cancelled;
```

A `Schema.Enum` owner is read as `OrderStatus.enums.paid`. An array owner can be indexed (`ORDER_STATUSES[1]`), but when code names single values, an object owner (`{ paid: "paid", ... } as const`) or `Schema.Enum` reads better.

### Widen a set by moving the widest set into the owner

`owner-extension` means a set adds values to an owner, such as `OrderStatus | "deleted"`. Put every value in the owner and derive the narrower set:

```ts
/** @hime5 shop.order-status */
export const ORDER_STATUS = { draft: "draft", paid: "paid", deleted: "deleted" } as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];
export type LiveStatus = Exclude<OrderStatus, "deleted">;
```

When the owner must stay narrow, write the wider set as a constant that spreads it, give that constant a tag of its own, and derive every wider type from it:

```ts
/** @hime5 shop.stored-status */
export const STORED_STATUS = { ...ORDER_STATUS, deleted: "deleted" } as const;
```

A type such as `OrderStatus | "deleted"` derives from the owner, so it is reported with or without a tag.

### Name a constant after its meaning

`concept-name` means that every word of a name, or of the last part of a concept id, is a number, an order or a kind of data, such as `ONE`, `HALF`, `FIRST_ITEM` or `list.items.value`. Ask at each use what the value means there, and declare one constant for each answer:

```ts
/** @hime5 shop.batch.smallest-size */
const SMALLEST_BATCH = 1;

/** @hime5 shop.batch.head-offset */
const AFTER_HEAD = 1;
```

Two constants may hold the same number, because equal numbers of different concepts fail nothing. Adding a word that repeats the file or the package, such as `BATCH_ONE`, passes the check and still says nothing. Where a function names the operation, such as `Arr.head` for `rows[0]` or `Arr.isReadonlyArrayEmpty` for `rows.length === 0`, call it and delete the constant.

`Concepts used in more than one role` in `vp run hime5 report` finds the same mistake under a better name: one constant serves as an index, an offset, a factor and a limit, or goes to parameters and properties with unrelated names. Each entry shows the uses; `--json` adds the expression and the enclosing function of every use under `mixedRoleConcepts`. Split the constant when a change to one use would not change the others. Keep it when every use is about the same idea, such as `rows.length > PAGE_SIZE` beside `offset + PAGE_SIZE`.

When the packages under `Equal value sets` each declare the same constant for the same idea, move it into a package that all of them depend on, and import it.

### Resolve owner-annotation findings

- `The concept <id> is already defined at <file>:<line>.`: if both declarations mean the same thing, keep one, export it, and derive or import at the other place. If they mean different things, rename one id so that each names its own meaning.
- `@hime5 needs a concept id.`: write the id after the tag.
- `@hime5 registers a concept only on a module-scope const or a module-scope type that no value derives.`: remove the tag from the function, class, property or local declaration.
- `@hime5 does not go on a generic type, because it is a template and not a concept. Remove the tag.`: remove the tag, and tag the constants and types that fill the template if they name concepts.

### Declare another concept that holds the same values

Two concepts may hold the same values by chance. When a change to one set must not change the other, such as an outside vocabulary, declare the set in full with an id that names its own meaning:

```ts
/** @hime5 css.media-scheme */
export type CssMediaScheme = "light" | "dark" | "no-preference";
```

It passes `owner-value-set`, `owner-extension`, `duplicate-value-set`, `library-value-set` and `duplicate-text`. `vp run hime5 report` lists it under `Equal value sets` when its values equal the set of another concept of the repository, and under `Values that another declaration holds` otherwise. The report leaves out test files, so derive a set in a test file from its owner instead of giving it an id. Read both lists after every change that adds a tag, and derive each entry that turns out to be the same concept. Inside an object type or a constant that has an id, a set of its own still restates the owner: the id names the whole, not the set.

### Dependency types and hand-written name lists

When a finding is `library-value-set`, `library-shape` or `hand-written-names`, read [dependency types and name lists](references/dependency-types-and-name-lists.md) before changing the code.

### Import a text that another constant holds

- `duplicate-text`: two constants outside tests hold the same text. Import the constant that the message names and delete this one. When the packages do not depend on each other, move it into a package that both depend on. When a change to one must not change the other, such as two services that happen to share a path, give each an id of its own.
- `shared-literal`: the text is a constant of `@r_masseater/glossary` or of a package under `sharedConstants`. Import the constant that the message names, and add the package to the nearest `package.json` when the message says so. An id of its own does not settle the finding, because the shared constant is the one name of that text. A text that a literal type already checks is not reported, unless it is the whole value of a constant, and neither is a text in a test file.

### Remove a second name of a type

`renamed-type` means a type only names another one, such as `type Mine = Order`. Write `Order` where `Mine` is used and delete `Mine`; `export type { Order } from "sorter"` re-exports a type under its own name. When the two are different concepts that only look alike today, declare the new one in full and tag it.

## Common Mistakes

### HIGH: Giving a restated set its own concept id

```ts
/** @hime5 shop.orders.open-statuses */
export const OPEN_STATUSES = ["draft", "paid"] as const;
```

`vp run hime5` passes, but open statuses are statuses of an order: the set is still a copy that will drift from the owner, and `vp run hime5 report` lists it under `Values that another declaration holds`. Derive the set from the owner instead, and keep an id of its own for a set whose meaning is independent of the owner.

## Completion

1. `vp run hime5` reports no finding and exits 0, run inside the Git repository with the changed files not ignored by Git.
2. `vp run hime5 report` lists under `Owner literals in non-owner positions` only values that come from another source, such as a dependency, every entry under `Equal value sets` is merged or belongs to concepts that do not change together, and every entry left under `Values that another declaration holds` and `Similar shapes` has been read and kept on purpose, as has every entry under `Concepts used in more than one role`.
3. The code behaves as before: only tags, types and the way values are named changed.

If a finding persists after a fix, read its message again: it names the owner (`<concept-id> (<binding>)`) to derive from.

## 出典

- [README](github:masseater/hime5/libs/hime5-rules/README.md)
- [the rules](github:masseater/hime5/libs/hime5-rules/src/hime5-rules.ts)
- [the task check](github:masseater/hime5/libs/hime5-rules/src/fix-concept-findings.boundary.test.ts)
