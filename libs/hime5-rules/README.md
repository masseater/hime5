# @r_masseater/hime5-rules

![Logo](https://raw.githubusercontent.com/masseater/hime5/main/logo.svg)

The official rules for the concept linter [`@r_masseater/hime5`](https://www.npmjs.com/package/@r_masseater/hime5), as a function that returns a config. They keep every concept of a TypeScript repository in one place, for a [Vite+](https://viteplus.dev) repository.

- `concept-tag`: every constant that holds a value and every type that no value derives names its concept with one `@hime5` tag.
- `concept-name`: the name of a declaration and the last part of its concept id say what it means, not only a number (`ONE`), an order (`FIRST`) or a kind of data (`VALUES`).
- `owner-annotation`: a concept id is defined once, on a declaration that can hold a concept.
- `owner-value-set` and `owner-extension`: a finite value set that repeats or extends the set of an owner is built from it, unless it has a concept id of its own.
- `owned-literal`: a literal that an owner holds is written through the owner, wherever the expected type holds only values of that owner.
- `shared-literal`: a text that [`@r_masseater/glossary`](https://www.npmjs.com/package/@r_masseater/glossary) names, such as `package.json`, is imported from it.
- `duplicate-text`: two constants outside tests do not hold the same text, unless each has a concept id of its own.
- `renamed-type`: a type does not only give another type a second name.
- `duplicate-value-set` and `hand-written-names`: two places do not write the same set, and a list of names is derived from the declarations that hold them.
- `library-value-set` and `library-shape`: a value set or an object shape that a dependency defines is taken from the dependency.

## Core Concepts

- **Config function**: `recommended()`, put in `extends` to register the rules and turn them on.
- **Concept and owner**: a named idea of the codebase and the one declaration that holds it, as `@r_masseater/hime5` finds them.
- **Another concept with the same values**: a declaration with a concept id of its own. The rules let it pass, and `vp run hime5 report` lists what it shares with other declarations, so that someone reads the list.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-lintframe @r_masseater/hime5 @r_masseater/hime5-rules string-width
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
  },
  run: { tasks: { hime5: hime5().task } },
});
```

```sh
vp run hime5
```

`recommended()` turns on every rule above under the plugin name `concepts`, and gives `shared-literal` the constants of `@r_masseater/glossary` whose text holds more than letters and digits, because a plain word such as `HEAD` or `dependencies` means something else from place to place. Each rule is turned off one at a time with `"off"`.

## Skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/hime5-rules": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

- [fix-concept-findings](skills/fix-concept-findings/SKILL.md)

## License

[MIT](LICENSE)
