# @r_masseater/hime5

This workspace is hime5, the concept checker. It reads the TypeScript project of every `tsconfig.json` in a repository and keeps each concept in one place: every module-scope constant that holds a value and every module-scope type that no value derives names its concept with `/** @hime5 <concept-id> */` on one line, with no description, so the id itself names what the value means, one concept id is defined once, and a finite value set or an object shape is written only by the constant that owns it, so every other place derives from that owner.

- Judge duplicates by concept id, never by value. Two concepts may hold the same values.
- A concept may hold one value or no value set. Only a concept whose constant holds a finite value set of two or more values is an owner that the value-set checks compare against.
- A constant in a test file is a concept but never an owner, because other code cannot derive from it. A literal in a test file is never an owned literal, because a test pins the value it expects.
- Functions and classes are not concepts, so a constant whose value can be called or constructed needs no tag.
- A type derived from a value with `typeof` restates that value's concept, so it takes no tag. A generic type is a template, not a concept, and needs no tag.
- `hime5 similar` lists pairs of tagged types that share at least three own properties, with the same names and types, when one holds all of the other's or the shared ones make up three quarters of both. It only lists candidates and never fails, because two concepts may share a shape and there is no tag that says they differ.
- msch runs this check through `checkRepository` and passes its own per-file source checks into the same pass, so each project is loaded once. Keep those checks in msch.
