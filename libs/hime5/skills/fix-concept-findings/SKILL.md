---
name: fix-concept-findings
description: >
  Use when hime5 (run by msch or as its own bin) reports a finding: concept-tag, owner-annotation,
  owner-value-set, owner-extension, owned-literal, duplicate-value-set, library-value-set,
  library-shape or hand-written-names. Covers writing a concept tag and deriving a value set or a
  literal from the constant that owns it.
---

# fix-concept-findings

hime5 keeps each concept in one place. Every module-scope constant that holds a value (including Effect `Schema.*`, `Context.Service`, `HttpApi*`, `Rpc*`, `Toolkit`, and `Workflow` definitions), and every non-generic module-scope type or interface that no existing concept or dependency type derives, names its concept with `@hime5 <concept-id>` in the JSDoc block above it, on a line of its own and with no description. A finite value set or an object shape is written only by the constant that owns it, and every other place derives from that owner.

```ts
/** @hime5 fu4.finding-model.severities */
export const SEVERITIES = ["informational", "low", "medium", "high"] as const;

export type Severity = (typeof SEVERITIES)[number];

/** @hime5 fu4.finding-model.finding */
export interface Finding {
  readonly severity: Severity;
}
```

A concept id is lowercase kebab-case segments joined by dots, starting with the short name of the package. An id is defined once across the repository and its upstream `.d.ts` dependencies. Functions, instantiable classes (including `Schema.Class`, `Schema.TaggedError`, and `Schema.TaggedRequest`), `declare const`, generic types, types derived from existing concepts or dependency types (`typeof`, `Pick`, `Omit`, `Exclude`, `Extract`, `extends`, indexed access), and data constants governed by an explicit type annotation or `satisfies` against an existing type contract are not new concepts and take no `@hime5` tag. A constant in a test file is a concept but never an owner, and a test may spell an owner's value as a literal.

## Findings

- `concept-tag`: a target module-scope constant or un-derived type has no `@hime5` tag, a derived type has one, its tag has a description after the id, or its JSDoc tags are split across multiple blocks. Write the tag with an id of its own and nothing after it, and put what the value means into the id. Other tags such as `@internal` or `@stability` go in the same block, one tag per line:

  ```ts
  /**
   * @hime5 page.limit
   * @stability experimental
   */
  ```

- `owner-annotation`: the tag is on something other than a module-scope const or an un-derived module-scope type, has no id, or repeats an id defined elsewhere (including in an upstream dependency's `.d.ts`). Move the tag or give the constant its own id.
- `owner-value-set`: a type or set spells out values an owner holds. Derive it from the owner: `(typeof OWNER)[number]`, `Exclude` or `Extract` of the owner's type, a copy of the owner's array, or `Schema.Literals([OWNER.a, OWNER.b])` from an object owner. When the restating set is the more basic one, make it the owner and derive the other from it.
- `owner-extension`: a set adds values to an owner. Add the values to the owner, or tag the wider set as its own concept and derive the narrower one from it.
- `owned-literal`: a literal is written where the type expects an owner's values — in call arguments, object properties, variable initializers, equality comparisons (`===`, `!==`, `==`, `!=` on either side), `switch` `case` clauses, `satisfies` expressions, or return values of functions and arrow functions with an explicit return type annotation. Write it through a binding of the owner.

  When defining an Effect `Schema` owner, prefer `Schema.Enum({ ... } as const)` so a single constant owns both the schema and the named value bindings via `<Schema>.enums.<name>`:

  ```ts
  /** @hime5 fu4.finding-model.severity */
  export const Severity = Schema.Enum({
    informational: "informational",
    low: "low",
    medium: "medium",
    high: "high",
  } as const);

  export type Severity = typeof Severity.Type;

  const isHigh = (severity: Severity): boolean => severity === Severity.enums.high;
  ```

  For a plain object owner without `Schema`, define the object constant and build derived arrays or `Schema.Literals` from it:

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
- `library-value-set` and `library-shape`: the values or the shape (`interface`, object `type`, discriminated union, or `Schema.Struct`) copy a type of a dependency or flow into a dependency's type slot. Import and derive from that type.
- `hand-written-names`: a list of names is written by hand where the names can be read from their source. Derive the list.

`hime5 similar` lists pairs of tagged types and `Schema.Struct` constants with nearly the same own properties. When the two name one concept, keep one and derive the other from it with `Pick`, `Omit`, `extends`, or shared `Schema.Struct` fields. When they name different concepts, leave them.

Do not turn a check off with a comment or a config. When a finding is wrong, fix hime5.
