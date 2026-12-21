---
name: fix-concept-findings
description: Use when the hime5 concept check (run as `vp run hime5` or through msch) fails on a TypeScript repository and its findings must be fixed - `concepts/concept-tag`, `concepts/owner-annotation`, `concepts/owner-value-set`, `concepts/owner-extension`, `concepts/duplicate-value-set`, `concepts/owned-literal`, `concepts/glossary-literal-only`, `concepts/hand-written-names`, `concepts/library-value-set` or `concepts/library-shape` - or when deciding whether a constant or type needs a `@hime5` concept tag, which id to give it, whether to derive a list or union from an existing one, and whether `@hime5-distinct` is justified. Also use when a value list, string union or object type repeats one that already exists and must be tied back to it. For a repository that has no concept tags yet, start with <skill:@r_masseater/hime5#adopt-concept-checks>.
---

# fix-concept-findings

hime5 keeps each concept of a TypeScript repository in one place. Every finding asks one question: is this value or type a new concept, or does it restate a concept that already has an owner? Answer it for each finding before you edit, because the two answers lead to opposite fixes: a new concept gets a `@hime5` tag, and a restated one is derived from its owner and gets no tag.

## Setup

The rules of this package run when `hime5` in `vite.config.ts` extends `recommended()` of `@r_masseater/hime5-rules`; a rule that does not apply to the repository is turned off one by one, such as `rules: { "concepts/library-shape": "off" }`. Run the check from the repository root:

```sh
vp run hime5
```

- It prints one line per finding with its rule id (`concepts/concept-tag`, `concepts/owner-value-set` and so on) and exits with code 1. With no findings it exits 0.
- It reads only the files that `git ls-files --cached --others --exclude-standard` lists, in the project of each `tsconfig.json`. Outside a Git repository, or for a file that `.gitignore` excludes or that no `tsconfig.json` includes, it reports nothing and still exits 0, so a clean result there proves nothing.
- Files that `.gitattributes` marks `linguist-generated` are skipped.

After the check passes, run `vp exec hime5 report`. It always exits 0 and lists what the check lets through: similar shapes, equal value sets under different concept ids, and every `@hime5-distinct` allowance with its reason.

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

- Put every tag of the declaration in one JSDoc block, one tag per line. Nothing may follow the id on the `@hime5` line, so the id itself must name what the value means. Prose goes on lines of its own in the same block.
- An id is defined once in the repository and in the `.d.ts` files of its dependencies. Use dotted kebab-case, such as `shop.orders.page-size`.
- Effect values that only look constructible need a tag too: `Schema.Literals`, `Schema.Struct`, `Schema.Enum`, `Context.Service`, `HttpApi*`, `Rpc*`, `Toolkit` and `Workflow` constants.
- No tag goes on a function, a class (including `Schema.Class` and `Schema.TaggedErrorClass`), a generic type, or a type derived with `typeof`, `Pick`, `Omit`, `Exclude`, `Extract`, `extends` or an indexed access. A tag on a derived constant or type is itself a `concept-tag` finding.
- A constant whose type annotation or `satisfies` names an existing type, such as `const EMPTY: readonly CartLine[] = []`, needs no tag but may carry one.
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

Literals inside `Exclude<...>` and `Extract<...>` are type arguments and are not reported. With an array owner, `[...ORDER_STATUSES]` and `Schema.Literals(ORDER_STATUSES)` derive from it; with a `Schema.Literals` owner, `Schema.Literals([...OrderStatus.literals])`. When two untagged sets are equal (`duplicate-value-set`), tag one of them as the owner and derive the other from it.

hime5 compares sets across the whole repository, so a finding can name a place in a package that the current one does not depend on. Do not add a dependency between such packages only to reach the owner: move the owner into a package that all of them depend on, creating a shared package when none exists, and derive the set from it in each place.

### Write an owner's value through its binding

`owned-literal` means a string literal such as `"paid"` equals a value that an owner holds, wherever it is written as a value: a comparison, a `switch` case, `satisfies`, a return, a call argument, an array element or the initializer of a constant, typed by the owner or not. The owner may be in this repository, in a dependency or in the glossary, but it counts only in its own package and in packages that list its package in `dependencies`, `devDependencies` or `peerDependencies`: the same string in a package that cannot import the owner is another concept and is not reported, so never add a dependency only to silence or to trigger the finding. The message names it and how to read the value (`ORDER_STATUS.paid`). Name the value through the owner:

```ts
import { ORDER_STATUS } from "./order-status.ts";
import type { OrderStatus } from "./order-status.ts";

export const isClosed = (status: OrderStatus): boolean =>
  status === ORDER_STATUS.shipped || status === ORDER_STATUS.cancelled;
```

A constant that only restates the value (`const PAID = "paid"`) is reported the same way. Purely numeric values, test files, module specifiers, the owner's own declaration, `@hime5-distinct` ranges and the files of the glossary package are not reported. A `Schema.Enum` owner is read as `OrderStatus.enums.paid`. An array owner can be indexed (`ORDER_STATUSES[1]`), but when code names single values, an object owner (`{ paid: "paid", ... } as const`) or `Schema.Enum` reads better.

### Read a glossary value and keep the glossary to literals

When `hime5` sets `glossary: "@r_masseater/<name>"`, every exported literal constant of that package is an owner, single values included, so a file name such as `"SKILL.md"` written in any package that depends on the glossary is `owned-literal`: import the glossary constant and read the value through it (`AGENT_DOCUMENTS.skill`). `glossary-literal-only` fails a file of that package that holds anything but exported constants of literals (also under `as const` or `satisfies`), exported types of literal types or derived from those constants, and relative imports of its own files: move functions, calls, regular expressions, spreads, computed keys and `let` out of it. Put a value into the glossary when the same concept is defined in three or more repositories (`hime5 compare` lists those as `glossaryCandidates`), not for every duplicate, so that the glossary stays small.

### Widen a set by moving the widest set into the owner

`owner-extension` means a set adds values to an owner, such as `OrderStatus | "deleted"`. Put every value in the owner and derive the narrower set:

```ts
/** @hime5 shop.order-status */
export const ORDER_STATUS = { draft: "draft", paid: "paid", deleted: "deleted" } as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];
export type LiveStatus = Exclude<OrderStatus, "deleted">;
```

A union of two owners, or a new tagged object that spreads the owner (`{ ...ORDER_STATUS, deleted: "deleted" }`), is still reported: the spread makes the original owner a subset of the new one.

### Resolve owner-annotation findings

- `The concept <id> is already defined.`: if both declarations mean the same thing, keep one, export it, and derive or import at the other place. If they mean different things, rename one id so that each names its own meaning.
- `@hime5 needs a concept id.`: write the id after the tag.
- `@hime5 registers a concept only on a module-scope const or a module-scope type that no value derives.`: remove the tag from the function, class, property or local declaration.
- The other `owner-annotation` messages concern `@hime5-distinct`; the next section gives its form.

### Allow a coincident set with @hime5-distinct only when the meanings are independent

`@hime5-distinct <reason>` lets a raw finite value set keep values that another owner also holds. Use it only when a change to one set must not change the other, such as an outside vocabulary:

```ts
/**
 * @hime5 css.media-scheme
 * @hime5-distinct CSS prefers-color-scheme media query vocabulary
 */
export type CssMediaScheme = "light" | "dark" | "no-preference";
```

It must sit in the same JSDoc block as a valid `@hime5` id, once, on one line, with a reason. It is rejected on a derived declaration, on a scalar and on a set that overlaps no owner. Every allowance appears under `Distinct value sets` in `vp exec hime5 report`, so a reviewer reads each reason. Sets of numbers that merely coincide across different concept ids fail nothing and need no allowance; `vp exec hime5 report` still lists them under `Equal value sets`.

### Dependency types and hand-written name lists

When a finding is `library-value-set`, `library-shape` or `hand-written-names`, read [dependency types and name lists](references/dependency-types-and-name-lists.md) before changing the code.

## Common Mistakes

### HIGH: Giving a restated set its own concept id

```ts
/** @hime5 shop.orders.open-statuses */
export const OPEN_STATUSES = ["draft", "paid"] as const;
```

The id does not make it a new concept: identity is judged by the values, so this is still `owner-value-set`, and the owner now fails `owner-extension` because it extends the new set. Derive the set from the owner instead.

### HIGH: Silencing a restated set with @hime5-distinct

A made-up reason such as `Open statuses are their own concept` makes `vp run hime5` pass, but the set is still a copy that will drift from the owner, and `vp exec hime5 report` lists it. Keep `@hime5-distinct` for sets whose meaning is independent of the owner.

### HIGH: Widening the type to escape the check

`export const OPEN: readonly string[] = ["draft", "paid"]` is reported as `owned-literal` for both values although `string` is not the owner's type. Type it with the owner's type and write the values through the owner.

### MEDIUM: Writing a description after the id

`/** @hime5 shop.orders.page-size Rows per page. */` and a description line directly under the `@hime5` line are `concept-tag` findings. Move the prose above the tag in the same block.

### MEDIUM: Splitting tags across blocks

`/** @internal */` followed by `/** @hime5 page.limit */` is a `concept-tag` finding, and `vp exec hime5 tag` skips such a declaration. Merge them into one block.

### MEDIUM: Tagging a derived type or constant

`/** @hime5 order.pick */ export type Summary = Pick<Order, "id">` is reported with `Remove the @hime5 tag`. A derived declaration restates its source, so it takes no tag.

## Completion

1. `vp run hime5` reports no finding and exits 0, run inside the Git repository with the changed files not ignored by Git.
2. `vp exec hime5 report` lists under `Equal value sets` only entries that are merged or is a numeric coincidence of unrelated concepts, and every entry left under `Distinct value sets` and `Similar shapes` has been read and kept on purpose.
3. The code behaves as before: only tags, types and the way values are named changed.

If a finding persists after a fix, read its message again: it names the owner (`<concept-id> (<binding>)`) to derive from.

## 出典

- [README](../../README.md)
- [the rules](../../src/rules.ts)
- [the task check](../../src/skill-tasks/fix-concept-findings.test.ts)
