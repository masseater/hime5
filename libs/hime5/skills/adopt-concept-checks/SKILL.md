---
name: adopt-concept-checks
description: Use when adding the hime5 concept check to a TypeScript repository or package whose constants and types carry no `@hime5` tags yet, or when many `concept-tag` findings appear at once, for example after a new package joins a repository that hime5 or msch already checks. Covers putting the `hime5` key and the rules of `@r_masseater/hime5-rules` in `vite.config.ts`, tagging every value and type in bulk with `hime5 --fix`, the declarations it leaves, the findings that appear only once owners are tagged, the `hime5 report` pass that follows, and which command belongs in CI. For fixing individual findings, fix-concept-findings is the guide.
---

# adopt-concept-checks

Bringing an untagged codebase under hime5 is three runs in a fixed order: `vp run hime5 --fix` writes the tags it can, `vp run hime5` reports what is left, and `vp run hime5 report` lists what the check lets through. The second run reports findings that the first one never showed, because a set becomes an owner only once it is tagged.

## 前提

- <skill:@r_masseater/hime5-rules#fix-concept-findings> explains how to fix each finding that `vp run hime5` reports.
- Sources: [README](github:masseater/hime5/libs/hime5/README.md), [the tags that `--fix` writes and the findings it leaves](github:masseater/hime5/libs/hime5/src/analysis/judgement.test.fixture.ts), [the package manifest](../../package.json).

## Setup

Install the linter, its rules and what they run on:

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-lintframe @r_masseater/hime5 @r_masseater/hime5-rules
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

Run every command from the repository root, inside its Git repository. hime5 reads only the files that Git lists (tracked, or untracked and not ignored). Outside a Git repository, such as in a copy without `.git`, it fails with the error of `git ls-files`. A file that `.gitignore` excludes is not checked, so check that `git ls-files --cached --others --exclude-standard` lists the files you expect. It also fails on each TypeScript file that no `tsconfig.json` reads, and names it: add it to an `include`, or to `ignores` when it is no code of the repository. A `tsconfig.json` with `"files": []` and `references` reads nothing, so give each project a `tsconfig.json` with an `include` of its own.

## Core Patterns

### Start from a clean working tree

`--fix` edits source files in place. Commit or stash other work first, so that `git diff` afterwards shows only the inserted tags.

### Insert the missing tags

```sh
vp run hime5 --fix
```

It inserts `/** @hime5 <id> */` above each declaration that the `concept-tag` rule reports, with the id `<package-short-name>.<module-kebab>.<symbol-kebab>`; for `ORDER_STATUS` in `src/order-status.ts` of `@acme/shop` that is `shop.order-status.order-status`. It also removes the tag of a declaration that is derived from an owner and of a constant that holds a function or a class. It never renames an id, numbers ids, merges duplicates or rewrites code to use an owner.

What it leaves stays a finding, and the message says what to do:

- `Its statement declares more than one constant`: split `export const MIN_ITEMS = 1, MAX_ITEMS = 50;` into one statement per constant and tag each.
- `Its JSDoc is split across multiple blocks`: merge the blocks into one, with `@hime5 <id>` on a line of its own.
- `Its JSDoc leaves a code fence or an inline tag open`: close it, then write `@hime5 <id>` on a line of its own in the same block.
- `The id ... is already defined`: the id exists in the repository, in a dependency's `.d.ts`, or was given to an earlier declaration in the same run. If the declaration means the same as the existing one, derive it from that one; otherwise choose another id.
- `The set at <file>:<line> holds its values`: derive it from that set. When the wider set is a constant, the check reports the part as `owner-value-set` once that constant has its tag; when it is a type, this finding stays until you derive the part. Give it an id by hand only when it is another concept.
- A finding of another rule, such as `duplicate-value-set`, `hand-written-names` or `duplicate-text`, without a `concept-tag` finding beside it: the declaration is a copy. Derive it from the original instead of tagging it. When two untagged sets are equal, tag one as the owner first.

### Fix what the check reports now

```sh
vp run hime5
```

Expect findings that the first run did not show. In this example, tagging `ORDER_STATUS` made it an owner, so `export type CartStatus = "draft" | "paid"` became `owner-value-set` and `status === "paid"` on an `OrderStatus` became `owned-literal`. Derive both:

```ts
import { ORDER_STATUS } from "./order-status.ts";
import type { OrderStatus } from "./order-status.ts";

export type CartStatus = Exclude<OrderStatus, "shipped">;

export const isPaid = (status: OrderStatus): boolean => status === ORDER_STATUS.paid;
```

Fix every finding as <skill:@r_masseater/hime5-rules#fix-concept-findings> describes and run `vp run hime5` again until it reports no finding and exits 0.

### Read the report and merge what it lists

```sh
vp run hime5 report
```

It exits 0 whatever it lists. Merge the entries under `Similar shapes` and `Equal value sets` into one concept, write the values under `Owner literals in non-owner positions` through their owner unless they come from another source, such as a dependency, derive every entry under `Values that another declaration holds` from that declaration unless a change to one must not change the other, and split each constant under `Concepts used in more than one role` that stands for more than one idea. Rename a generated id that repeats the module name or does not say what the value means, such as `shop.order-status.order-status`; keep it unique and run `vp run hime5` again after renaming.

### Gate CI on the check only

Run `vp run hime5` in CI and in the pre-push hook: it exits 1 on any finding. Never run `hime5 report` or `--fix` there: the report does not fail on a finding, and `--fix` rewrites files.

## Common Mistakes

### HIGH: Stopping after `--fix`

It leaves the declarations above untagged, and the owners it creates turn restated copies and literals into findings that only the next `vp run hime5` reports. Run the check again and then the report; finish both.

### HIGH: Tagging a copy by hand to silence it

An id of its own says that the declaration is another concept, so the check lets it pass and `hime5 report` lists it under `Equal value sets` when the two sets are equal, and under `Values that another declaration holds` otherwise. A copy of the same concept stays a copy that will drift. Derive it from the owner and give it no tag.

## Completion

1. `git diff` shows only tags, split statements, merged JSDoc blocks and code that now derives from owners; behavior is unchanged.
2. `vp run hime5` reports no finding and exits 0.
3. `hime5 report` lists under `Owner literals in non-owner positions` only values that come from another source, and every other entry has been merged or kept on purpose.
4. CI runs `vp run hime5`.
