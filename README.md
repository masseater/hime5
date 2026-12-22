# Concept Linter

![Logo](logo.svg)

A linter for a [Vite+](https://viteplus.dev) repository that keeps every concept of a TypeScript repository in one place: each constant and type names its concept with a `@hime5` tag, and a finite set of values or an object shape is written only by the constant that owns it. It reads the projects with [tsrs](https://github.com/oxc-project/tsrs), runs rules written in TypeScript or Rust, and takes all of its settings from `vite.config.ts`.

```ts
import { hime5 } from "@r_masseater/hime5";
import { recommended } from "@r_masseater/hime5-rules";
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";

export default defineConfig({
  hime5: { extends: [recommended()] },
  run: { tasks: { hime5: hime5().task } },
});
```

```sh
vp run hime5
```

The packages are published to npm under the `@r_masseater` scope. Each package has a README in its own directory under [`libs/`](libs) that says how to install and use it.

## License

[AGPL-3.0](LICENSE) for the repository. Each package carries its own `LICENSE`.
