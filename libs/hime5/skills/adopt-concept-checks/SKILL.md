---
name: adopt-concept-checks
description: Use when adding the hime5 concept check to a TypeScript repository or package whose constants and types carry no `@hime5` tags yet, or when many `concept-tag` findings appear at once, for example after a new package joins a repository that hime5 or msch already checks. Covers putting the `hime5` key and the rules of `@r_masseater/hime5-rules` in `vite.config.ts`, tagging every value and type in bulk with `hime5 tag`, the declarations it skips, the findings that appear only once owners are tagged, the `hime5 report` pass that follows, and which command belongs in CI. For fixing individual findings, fix-concept-findings is the guide.
---

# adopt-concept-checks

Bringing an untagged codebase under hime5 is three runs in a fixed order: `hime5 tag` writes the tags it can, `vp run hime5` reports what is left, and `hime5 report` lists what the check lets through. The second run reports findings that the first check never showed, because a set becomes an owner only once it is tagged.

## 前提

- <skill:@r_masseater/hime5-rules#fix-concept-findings> explains how to fix each finding that step 3 reports.
- Sources: [README](https://github.com/masseater/hime5/blob/e90e908c4932a38b2c3318b3afa2216898d87f89/libs/hime5/README.md), [tag and its output](https://github.com/masseater/hime5/blob/e90e908c4932a38b2c3318b3afa2216898d87f89/libs/hime5/native/core/src/repository/tag_writer.rs) and [its tests](https://github.com/masseater/hime5/blob/e90e908c4932a38b2c3318b3afa2216898d87f89/libs/hime5/src/tag.boundary.test.ts), [the commands](https://github.com/masseater/hime5/blob/e90e908c4932a38b2c3318b3afa2216898d87f89/libs/hime5/src/commands.ts), [the package manifest](../../package.json).

## Setup

Install the linter, its rules and what they run on:

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-lintframe @r_masseater/hime5 @r_masseater/hime5-rules string-width
```

Turn the rules on in `vite.config.ts` and give the repository a task for the check. Without a rule the run fails.

```ts
import { hime5 } from "@r_masseater/hime5";
import { recommended } from "@r_masseater/hime5-rules";
import { defineConfig } from "@r_masseater/vpa";

export default defineConfig({
  hime5: { extends: [recommended()] },
  run: { tasks: { hime5: hime5().task } },
});
```

It runs on Node.js 26.13.1 or later.

Run every command from the repository root, inside its Git repository. hime5 reads only the files that Git lists (tracked, or untracked and not ignored). Outside a Git repository it fails with the error of `git ls-files`. It also fails on each TypeScript file that no `tsconfig.json` reads, and names it: add it to an `include`, or to `ignores` when it is no code of the repository. A `tsconfig.json` that only has `references` reads nothing, so give each project a `tsconfig.json` with an `include` of its own.

## Core Patterns

### Start from a clean working tree

`hime5 tag` edits source files in place. Commit or stash other work first, so that `git diff` afterwards shows only the inserted tags.

### Insert the missing tags

```sh
vp exec hime5 tag
```

It inserts `/** @hime5 <id> */` above each declaration that the `concept-tag` check would report, with the id `<package-short-name>.<module-kebab>.<symbol-kebab>`; for `ORDER_STATUS` in `src/order-status.ts` of `@acme/shop` that is `shop.order-status.order-status`. It exits 0 unless a file cannot be written, and prints:

```text
Tagged 3 declaration(s) in 2 file(s).
Skipped 2 declaration(s):
- src/order-status.ts:9 MIN_ITEMS shop.order-status.min-items: the statement declares more than one constant, so one JSDoc block cannot name each of them
- src/order-status.ts:9 MAX_ITEMS shop.order-status.max-items: the statement declares more than one constant, so one JSDoc block cannot name each of them
```

`vp exec hime5 --fix` inserts the same tags while it checks, and also removes the tag of a declaration that is derived from an owner.

It never renames an id, numbers ids, merges duplicates or rewrites code to use an owner. Tag each skipped declaration by hand:

- `the statement declares more than one constant`: split `export const MIN_ITEMS = 1, MAX_ITEMS = 50;` into one statement per constant and tag each.
- `its JSDoc tags are split across multiple blocks`: merge the blocks into one, with `@hime5 <id>` on a line of its own.
- `the concept id is already defined`: the id exists in the repository, in a dependency's `.d.ts`, or earlier in the same run. If the declaration means the same as the existing one, derive it from that one; otherwise choose another id.
- `its name gives no concept id`: write an id that names what the value means.
- `the file on disk is no longer the text that was read`: the file was saved while the command ran, and is left as it was saved. Run `vp exec hime5 tag` again.

### Fix what the check reports now

```sh
vp run hime5
```

Expect findings that the first run did not show. In this example, tagging `ORDER_STATUS` made it an owner, so `export type CartStatus = "draft" | "paid"` became `owner-value-set` and `status === "paid"` became `owned-literal`. `hime5 tag` had also tagged `CartStatus` as a concept of its own: when you derive it (`Exclude<OrderStatus, "shipped">`), run `vp exec hime5 --fix` to remove that tag, because a derived type takes none.

```ts
import { ORDER_STATUS } from "./order-status.ts";
import type { OrderStatus } from "./order-status.ts";

export type CartStatus = Exclude<OrderStatus, "shipped">;

export const isPaid = (status: OrderStatus): boolean => status === ORDER_STATUS.paid;
```

Fix every finding as <skill:@r_masseater/hime5-rules#fix-concept-findings> describes and run `vp run hime5` again until it reports no finding and exits 0.

### Read the report and merge what it lists

```sh
vp exec hime5 report
```

It always exits 0. Merge the entries under `Similar shapes` and `Equal value sets` into one concept, write the values under `Owner literals in non-owner positions` through their owner, check the reason of every `Distinct value sets` entry, and split each constant under `Concepts used in more than one role` that stands for more than one idea. Rename a generated id that repeats the module name or does not say what the value means, such as `shop.order-status.order-status`; keep it unique and run `vp run hime5` again after renaming.

### Gate CI on the check only

Run `vp run hime5` in CI and in the pre-push hook: it exits 1 on any finding. Never run `hime5 report` or `hime5 tag` there: neither fails on a finding, and `hime5 tag` rewrites files.

## Common Mistakes

### HIGH: Stopping after `hime5 tag`

The command exits 0 and reports success, but it leaves the skipped declarations untagged and creates owners whose restated copies and literals are reported only on the next `vp run hime5`. Its own output ends with the two remaining steps; finish both.

### HIGH: Keeping a generated tag on a restated set

`hime5 tag` tags every untagged set, including copies such as `CartStatus`. A copy with an id of its own still fails `owner-value-set`, and adding `@hime5-distinct` to it only moves it into `hime5 report`. Derive it from the owner and remove its tag.

### MEDIUM: Checking a directory that Git does not list

A copy without `.git` fails with the error of `git ls-files`, and a file that `.gitignore` excludes is not checked; when every file is excluded, the run fails because no file is left to check. Check that `git ls-files --cached --others --exclude-standard` lists the files you expect.

## Completion

1. `git diff` shows only tags, split statements, merged JSDoc blocks and code that now derives from owners; behavior is unchanged.
2. `vp run hime5` reports no finding and exits 0.
3. `hime5 report` shows `(0)` for `Owner literals in non-owner positions`, and every other entry has been merged or kept on purpose.
4. CI runs `vp run hime5`.
