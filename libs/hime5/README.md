# @r_masseater/hime5

![Logo](https://raw.githubusercontent.com/masseater/hime5/main/logo.svg)

A concept linter for TypeScript repositories, configured in the `hime5` key of the `vite.config.ts` of a [Vite+](https://viteplus.dev) repository. It reads every `tsconfig.json` project with [tsrs](https://github.com/oxc-project/tsrs) and runs rules written in TypeScript or Rust, and it has no rules of its own: the official ones are in [`@r_masseater/hime5-rules`](https://www.npmjs.com/package/@r_masseater/hime5-rules).

- Every module-scope constant that holds a value names its concept: `/** @hime5 retry.limit */`.
- Every module-scope type that no value derives names its concept the same way. A type derived with `typeof` takes no tag.
- One concept id is defined once in the repository.
- A finite value set or an object shape is written only by the constant that owns it, and every other place derives from that owner.

## Core Concepts

- **Concept**: one idea of the codebase, named by an id in a `@hime5` tag on the constant or type that holds it.
- **Owner**: the single declaration of a concept id. A value set or object shape is written only there.
- **Derivation**: every other place builds from the owner instead of writing the value again.
- **Rule**: a check over the concepts and owners. The package has none, so rules come from `extends` or your own plugins.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later. The analysis is a native addon for `darwin-arm64`, `linux-x64-gnu` and `win32-x64-msvc`, and the package holds all three.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-lintframe @r_masseater/hime5 @r_masseater/hime5-rules
```

In `vite.config.ts`:

```ts
import { hime5 } from "@r_masseater/hime5";
import { recommended } from "@r_masseater/hime5-rules";
import { defineConfig } from "@r_masseater/vpa";

export default defineConfig({
  hime5: {
    extends: [recommended()],
    rules: { "concepts/library-shape": "off" },
    ignores: ["**/*.test.ts"],
  },
  run: { tasks: { hime5: hime5().task } },
});
```

```sh
vp run hime5
vp run hime5 --fix
```

`--fix` writes the corrections that have only one right answer: it adds a missing `@hime5` tag with an id generated from the package, the module and the name, and removes the tag of a declaration that is derived from an owner and of a constant that holds a function or a class. It tags no copy that a rule in use reports, no set whose values another set already holds, no declaration whose generated id is already defined, and none that shares its statement, splits its JSDoc into several blocks or leaves a code fence or an inline tag open in it: those need a decision, and the finding says which.

The run fails without a rule turned on, and when one of the `.ts`, `.tsx`, `.mts` and `.cts` files to check is not read, because no `tsconfig.json` includes it, its `tsconfig.json` cannot be read or the file does not parse. The message names the file and the fault. Add such a file to an `include` or leave it out with `ignores`. A `tsconfig.json` with `"files": []` and `references` reads none. Declaration files and files that Git marks `linguist-generated` may stay unread. The linter checks the whole repository in one run, so `overrides` cannot be written. It reads as many projects at a time as there are cores, in one process, and stores nothing between runs.

## Shared constants

`sharedConstants` names the texts that a package already exports as constants, by package and by name. A rule on `shared-literal` problems then stops the same text anywhere else outside tests, and the message says what to import. `recommended()` of `@r_masseater/hime5-rules` gives the constants of `@r_masseater/glossary`; your own packages go beside it:

```ts
hime5: {
  extends: [recommended()],
  sharedConstants: { "@acme/words": { MANIFEST_FILE: "manifest.json" } },
},
```

## Commands

```sh
vp run hime5 report
vp run hime5 report --json
```

`report` lists similar shapes, equal finite value sets across different concept ids, owner literals written in positions that take every value of an owner the package can import, values that a declaration with a concept id of its own shares with another declaration, and constants used in more than one role, such as a `1` that is both an index and a limit, without failing. It fails only outside a Git repository and where no `tsconfig.json` under the directory reads a TypeScript file. A file or a `tsconfig.json` that cannot be read is left out of the lists and named under `Files that cannot be read`, which is `faults` in the JSON. Declarations and literals in test files are in none of the lists. `--json` prints the same lists as JSON.

## Write a rule

A rule receives the concepts and owners that the linter found, and the problems it found, each named by rule. A rule that returns the problems of one name says so with `reports`, such as `reports: "library-shape"`. A copy whose rule is not on is no reason to leave out the missing tag of its declaration.

```ts
import { definePlugin, defineRule } from "@r_masseater/hime5";

const smallOwner = defineRule({
  meta: { description: "An owner holds at least three values" },
  check: ({ owners }) =>
    owners
      .filter(({ values }) => values.length < 3)
      .map(({ file, line, column, id }) => ({
        file,
        line,
        column,
        message: `${id} holds fewer than three values`,
      })),
});

export const local = definePlugin({ rules: { "small-owner": smallOwner } });
```

A reported problem may carry `fix: { start, end, text }`, in offsets of the file without its byte order mark, and `--fix` writes it. Register it under `plugins: { local }` and turn it on with `rules: { "local/small-owner": "error" }`. A rule in Rust reads the same concepts and owners, without the problems. Depend on the `hime5-core` crate at the git tag of the installed version, because the npm package does not hold the crate.

```toml
[lib]
crate-type = ["cdylib"]

[dependencies]
hime5-core = { git = "https://github.com/masseater/hime5", tag = "hime5-v<version>" }
```

```rust
use hime5_core::{Context, Finding, NoOptions, Read, Refused, Rule, plugin};

pub struct SmallOwner;

impl Rule for SmallOwner {
    type Read = Read;
    type Options = NoOptions;
    const NAME: &'static str = "small-owner";
    const DESCRIPTION: &'static str = "An owner holds at least three values";

    fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
        for owner in context.read().owners.iter().filter(|owner| owner.values.len() < 3) {
            context.report(Finding {
                file: owner.file.clone(),
                line: Some(owner.line),
                column: Some(owner.column),
                message: format!("{} holds fewer than three values", owner.id),
                ..Finding::default()
            });
        }
        Ok(())
    }
}

plugin!(SmallOwner);
```

Export the plugin from a module next to the `Cargo.toml` of the crate, because the addon is looked for there:

```ts
import { nativePlugin } from "@r_masseater/hime5";

export const local = nativePlugin(import.meta.url);
```

## Skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/hime5": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

- [adopt-concept-checks](skills/adopt-concept-checks/SKILL.md)

## License

[MIT](LICENSE). See `THIRD-PARTY-NOTICES.txt` for the crates and the library files of TypeScript in the addon.
