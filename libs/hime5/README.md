# @r_masseater/hime5

![Logo](https://raw.githubusercontent.com/masseater/hime5/main/logo.svg)

A concept linter for TypeScript repositories, configured in the `hime5` key of the `vite.config.ts` of a [Vite+](https://viteplus.dev) repository. It reads every `tsconfig.json` project with [tsrs](https://github.com/oxc-project/tsrs) and runs rules written in TypeScript or Rust, and it has no rules of its own: the official ones are in [`@r_masseater/hime5-rules`](https://www.npmjs.com/package/@r_masseater/hime5-rules).

- Every module-scope constant that holds a value names its concept: `/** @hime5 retry.limit */`.
- Every module-scope type that no value derives names its concept the same way. A type derived with `typeof` takes no tag.
- One concept id is defined once in the repository.
- A finite value set or an object shape is written only by the constant that owns it, and every other place derives from that owner.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-lintframe @r_masseater/hime5 @r_masseater/hime5-rules string-width tsrs
```

```ts
import { hime5 } from "@r_masseater/hime5";
import { recommended } from "@r_masseater/hime5-rules";
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";

export default defineConfig({
  hime5: {
    extends: [recommended()],
    rules: { "concepts/library-shape": "off" },
    ignores: ["**/*.test.ts"],
  },
  run: { tasks: { hime5: hime5.task } },
});
```

```sh
vp run hime5
```

Without a rule turned on, the run fails with `0 enabled rules`. The linter checks the whole repository in one run, so `overrides` cannot be written. It reads the projects in as many worker processes as there are idle cores and memory for them.

## Commands

```sh
vp exec hime5 tag
vp exec hime5 report
vp exec hime5 similar
vp exec hime5 concepts --json
vp exec hime5 compare a.json b.json
```

`tag` inserts the missing `@hime5` tags with ids generated from the package, the module and the name, and skips every declaration whose id is already defined. `report` lists similar shapes, equal finite value sets across different concept ids, and `@hime5-distinct` allowances without failing. `similar` lists only the shape candidates. `concepts` lists every concept with its export paths, usage and values, single-literal constants included, and `compare` compares such lists across repositories, including equal single values and `glossaryCandidates`, the literal values that constants define in three or more repositories. The concepts lists do not carry the `glossary` setting, so a candidate that the glossary already owns is still listed.

## Glossary

`glossary` names the one package that holds literal values shared across repositories, as a canonical home for strings such as file names:

```ts
hime5: { extends: [recommended()], glossary: "@r_masseater/<name>" }
```

Every exported literal constant of that package is an owner even when it holds one value, and `owned-literal` fails any string literal that equals a value of an owner, in a value position outside tests, module specifiers and `@hime5-distinct` ranges, but only in the owner's own package and in packages that list the owner's package in `dependencies`, `devDependencies` or `peerDependencies`. Equal strings in packages that cannot import the owner are other concepts; `hime5 compare` lists them. `glossary-literal-only` keeps the package to exported literal constants and literal types. Move a value there when the same concept is defined in three or more repositories, not for every duplicate.

## Write a rule

A rule receives the concepts and owners that the linter found, and the problems it found, each named by rule.

```ts
import { definePlugin, defineRule } from "@r_masseater/hime5";

const smallOwner = defineRule({
  meta: { description: "An owner holds at least three values" },
  check: ({ owners }) =>
    owners
      .filter(({ values }) => values.length < 3)
      .map(({ file, line, column, id }) => ({
        rule: "small-owner",
        file,
        line,
        column,
        message: `${id} holds fewer than three values`,
      })),
});

export const local = definePlugin({ rules: { "small-owner": smallOwner } });
```

Register it under `plugins: { local }` and turn it on with `rules: { "local/small-owner": "error" }`. A rule in Rust reads the same list: depend on the `hime5-core` crate in the `crate` directory of this package and export the plugin with `nativePlugin`.

## Skills

- [adopt-concept-checks](skills/adopt-concept-checks/SKILL.md)

## License

[MIT](LICENSE)
