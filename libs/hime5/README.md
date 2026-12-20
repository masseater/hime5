# @r_masseater/hime5

Keeps every concept of a TypeScript repository in one place.

- Every module-scope constant that holds a value names its concept: `/** @hime5 retry.limit */`.
- Every module-scope type that no value derives names its concept the same way. A type derived with `typeof` takes no tag.
- One concept id is defined once in the repository.
- A finite value set or an object shape is written only by the constant that owns it, and every other place derives from that owner.

```sh
hime5 .
```

`hime5 .` reads the TypeScript projects of the repository in as many worker processes as there are idle cores and memory for them, and reports the same problems as reading them one after another.

`hime5 . --tag-missing` adds the missing tags with ids generated from the package, the module and the name, and skips every declaration whose id is already defined. Run `hime5 .` and `hime5 report` after it to fix what remains.

`hime5 report` outputs similar shapes, equal finite value sets across different concept ids, owner literals written in non-owner positions, and `@hime5-distinct` allowances. It never fails.

## Agent skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/hime5": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

## License

[MIT](LICENSE)
