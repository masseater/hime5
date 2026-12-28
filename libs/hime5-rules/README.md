# @r_masseater/hime5-rules

![Logo](https://raw.githubusercontent.com/masseater/hime5/main/logo.svg)

The official rules for the concept linter [`@r_masseater/hime5`](https://www.npmjs.com/package/@r_masseater/hime5), as functions that return a config. They keep every concept of a TypeScript repository in one place, for a [Vite+](https://viteplus.dev) repository.

- `concept-tag`: every constant that holds a value and every type that no value derives names its concept with one `@hime5` tag.
- `owner-annotation`: a concept id is defined once, and a `@hime5-distinct` allowance carries a reason.
- `owner-value-set` and `owner-extension`: a finite value set is written only by the constant that owns it, and a set that extends an owner is built from it.
- `owned-literal`: a literal that an owner holds is written through the owner.
- `duplicate-value-set` and `hand-written-names`: two places do not write the same set, and a list of names is derived from the declarations that hold them.
- `library-value-set` and `library-shape`: a value set or an object shape that a dependency defines is taken from the dependency.

## Core Concepts

- **Config function**: `recommended()` or `concepts()`, put in `extends` to register the rules.
- **Concept and owner**: a named idea of the codebase and the one declaration that holds it, as `@r_masseater/hime5` finds them.
- **Allowance**: a `@hime5-distinct` comment with a reason, which says two equal things are different concepts.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/hime5 @r_masseater/hime5-rules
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
  },
  run: { tasks: { hime5: hime5().task } },
});
```

```sh
vp run hime5
```

`recommended()` turns on every rule above under the plugin name `concepts`, and `concepts()` gives the same rules on their own. Each rule is turned off one at a time with `"off"`. Every rule is also exported by its own name, such as `conceptTag`, for a plugin that registers only some of them.

## Skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/hime5-rules": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

- [fix-concept-findings](skills/fix-concept-findings/SKILL.md)

## License

[MIT](LICENSE)
