# @r_masseater/hime5-rules

![Logo](https://raw.githubusercontent.com/masseater/hime5/main/logo.svg)

The official rules for the concept linter [`@r_masseater/hime5`](https://www.npmjs.com/package/@r_masseater/hime5), as functions that return a config. They keep every concept of a TypeScript repository in one place, for a [Vite+](https://viteplus.dev) repository.

- `concept-tag`: every constant that holds a value and every type that no value derives names its concept with one `@hime5` tag.
- `owner-annotation`: a concept id is defined once, and a `@hime5-distinct` allowance carries a reason.
- `owner-value-set` and `owner-extension`: a finite value set is written only by the constant that owns it, and a set that extends an owner is built from it.
- `owned-literal`: a string literal that an owner holds is written through the owner wherever it appears in a value position, not only where the expected type is the owner's. It applies only in the owner's own package and in the packages that depend on it.
- `glossary-literal-only`: the package named by `glossary` holds only exported constants and types made of literals.
- `duplicate-value-set` and `hand-written-names`: two places do not write the same set, and a list of names is derived from the declarations that hold them.
- `library-value-set` and `library-shape`: a value set or an object shape that a dependency defines is taken from the dependency.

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
  run: { tasks: { hime5: hime5.task } },
});
```

```sh
vp run hime5
```

The glossary is one package named in the `hime5` key, `glossary: "@r_masseater/<name>"`; every exported literal constant there is an owner, single values included. Put a value there when the same concept is defined in three or more repositories.

`recommended()` turns on every rule above under the plugin name `concepts`, and `concepts()` gives the same rules on their own. Each rule is turned off one at a time with `"off"`. Every rule is also exported by its own name, such as `conceptTag`, for a plugin that registers only some of them.

## Skills

- [fix-concept-findings](skills/fix-concept-findings/SKILL.md)

## License

[MIT](LICENSE)
