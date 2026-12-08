---
name: fix-concept-findings
description: >
  Use when hime5 (run by msch or as its own bin) reports a finding: concept-tag, owner-annotation,
  owner-value-set, owner-extension, owned-literal, duplicate-value-set, library-value-set,
  library-shape or hand-written-names. Covers writing a concept tag and deriving a value set or a
  literal from the constant that owns it.
---

# fix-concept-findings

hime5 keeps each concept in one place. Every module-scope constant that holds a value, and every module-scope type that no value derives, names its concept with `/** @hime5 <concept-id> */` on the one line above it, with no description, and a finite value set or an object shape is written only by the constant that owns it. Every other place derives from that owner.

```ts
/** @hime5 fu4.finding-model.severities */
export const SEVERITIES = ["informational", "low", "medium", "high"] as const;

export type Severity = (typeof SEVERITIES)[number];

/** @hime5 fu4.finding-model.finding */
export interface Finding {
  readonly severity: Severity;
}
```

A concept id is lowercase kebab-case segments joined by dots, starting with the short name of the package. An id is defined once in a repository. Functions, classes and generic types are not concepts, and a type derived from a value with `typeof` takes no tag, because the value names the concept. A constant in a test file is a concept but never an owner, and a test may spell an owner's value as a literal.

## Findings

- `concept-tag`: a module-scope constant holding a value or a module-scope type that no value derives has no `@hime5` tag, a type derived with `typeof` has one, its tag has a description after the id, or the comment spans several lines. Write the tag on one line with an id of its own and nothing after it, and put what the value means into the id.
- `owner-annotation`: the tag is on something other than a module-scope const or a module-scope type that no value derives, has no id, or repeats an id defined elsewhere. Move the tag or give the constant its own id.
- `owner-value-set`: a type or set spells out values an owner holds. Derive it from the owner: `(typeof OWNER)[number]`, `Exclude` or `Extract` of the owner's type, or a copy of the owner's array. When the restating set is the more basic one, make it the owner and derive the other from it.
- `owner-extension`: a set adds values to an owner. Add the values to the owner, or tag the wider set as its own concept and derive the narrower one from it.
- `owned-literal`: a literal is written where the type expects an owner's values. Write it through a binding of the owner. For an array owner, add an object that names each value and build the array from it:

  ```ts
  /** @hime5 fu4.finding-model.severity-by-name */
  export const SEVERITY = {
    informational: "informational",
    low: "low",
    medium: "medium",
    high: "high",
  } as const;

  export const SEVERITIES = [
    SEVERITY.informational,
    SEVERITY.low,
    SEVERITY.medium,
    SEVERITY.high,
  ] as const;

  severity(SEVERITY.high);
  ```

- `duplicate-value-set`: two places spell the same set and neither is an owner. Tag one as the owner and derive the other from it.
- `library-value-set` and `library-shape`: the values or the shape copy a type of a dependency. Import and derive from that type.
- `hand-written-names`: a list of names is written by hand where the names can be read from their source. Derive the list.

`hime5 similar` lists pairs of types with nearly the same own properties. When the two name one concept, keep one and derive the other from it with `Pick`, `Omit` or `extends`. When they name different concepts, leave them.

Do not turn a check off with a comment or a config. When a finding is wrong, fix hime5.
