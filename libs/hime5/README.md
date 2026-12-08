# @r_masseater/hime5

Keeps every concept of a TypeScript repository in one place.

- Every module-scope constant that holds a value names its concept: `/** @hime5 retry.limit */`.
- Every module-scope type that no value derives names its concept the same way. A type derived with `typeof` takes no tag.
- One concept id is defined once in the repository.
- A finite value set or an object shape is written only by the constant that owns it, and every other place derives from that owner.

```sh
hime5 .
```

`hime5 similar` lists pairs of tagged types whose own properties are nearly the same, as candidates for one concept. It never fails.

## Agent skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/hime5": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

## License

[MIT](LICENSE)
