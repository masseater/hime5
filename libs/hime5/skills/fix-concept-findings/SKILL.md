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

A concept id is lowercase kebab-case segments joined by dots, starting with the short name of the package. An id is defined once across the repository and its upstream `.d.ts` dependencies. Functions, instantiable classes (including `Schema.Class`, `Schema.TaggedError`, and `Schema.TaggedRequest`), `declare const`, generic types, types derived from existing concepts or dependency types (`typeof`, `Pick`, `Omit`, `Exclude`, `Extract`, `extends`, indexed access), constants built by referencing an owner's binding (`Schema.Literals(OWNER)`, `Schema.Literals([OWNER.a, OWNER.b])`, arrays or tuples built from `OWNER` properties, `Object.values(OWNER)`), and data constants governed by an explicit type annotation or `satisfies` against an existing type contract are not new concepts, take no `@hime5` tag, and do not register as new owners. Constants initialized with regular function calls do not register as value-set owners from the function's return type. A constant in a test file is a concept but never an owner, and a test may spell an owner's value as a literal.

## Tagging an existing repository

When a repository or a large workspace adopts hime5, run `hime5 . --tag-missing` first. It adds `@hime5 <package-short-name>.<module-kebab>.<symbol-kebab>` on its own line to every declaration that the `concept-tag` check reports as missing a tag, inside the declaration's existing JSDoc block when it has one. It skips, and lists, every declaration whose generated id is already defined in the repository, in an upstream `.d.ts` or earlier in the same run, every constant that shares its statement with another, and every declaration whose JSDoc tags are already split across blocks. It never rewrites a constant to derive from an owner, merges duplicates or renames an id.

`--tag-missing` is only the first step of one set. Always finish the other two before you stop:

1. Run `hime5 .` and fix every finding it reports, including the skipped declarations.
2. Run `hime5 report` (add `--json` when a script reads it) and merge the similar shapes, equal value sets and owner literals in non-owner positions that it lists, and rename every generated id that does not name what the value means.

## Findings

- `concept-tag`: a target module-scope constant or un-derived type has no `@hime5` tag, a derived type or owner-derived constant has one, its tag has a description after the id, or its JSDoc tags are split across multiple blocks. Write the tag with an id of its own and nothing after it, and put what the value means into the id. Other tags such as `@internal`, `@stability`, or `@hime5-distinct` go in the same block, one tag per line:

  ```ts
  /**
   * @hime5 page.limit
   * @stability experimental
   */
  ```

- `owner-annotation`: `@hime5` or `@hime5-distinct` is on something other than an un-derived module-scope const or type, has no id or reason, repeats a concept id defined elsewhere (including in an upstream dependency's `.d.ts`), or carries `@hime5-distinct` when the declaration does not spell a raw finite value set overlapping another owner.
- `owner-value-set`: a type or constant spells out raw values equal to or a subset of an owner's value set (even when given a different `@hime5` concept id). Derive it from the owner: `(typeof OWNER)[number]`, `Exclude` or `Extract` of the owner's type, `Schema.Literals(OWNER)`, `[OWNER.a, OWNER.b] as const`, or `Schema.Literals([OWNER.a, OWNER.b])` from an object owner. When the restating set is the more basic one, make it the owner and derive the other from it. Only when two overlapping raw value sets genuinely represent distinct domain concepts that must evolve independently, add `@hime5-distinct <reason>` in the same JSDoc block:

  ```ts
  /**
   * @hime5 css.color-scheme
   * @hime5-distinct CSS color-scheme media feature only accepts light or dark independently of app themes
   */
  export const CSS_COLOR_SCHEMES = ["light", "dark"] as const;
  ```

- `owner-extension`: a set adds values to an owner (either by extending the owner without registering the wider constant concept, or by spelling a raw superset of an owner's values without referencing the owner). Add the values to the owner, or register the wider constant as the canonical owner and derive the narrower subset from it.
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

  For a plain object owner, define the object constant once and build derived arrays or `Schema.Literals` from its bindings without adding `@hime5` to the derived constants:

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

  export const SeveritySchema = Schema.Literals(SEVERITIES);

  severity(SEVERITY.high);
  ```

- `duplicate-value-set`: two places spell the same set and neither is an owner. Tag one constant as the owner and derive the other from it.
- `library-value-set` and `library-shape`: the values or the shape (`interface`, object `type`, discriminated union, or `Schema.Struct`) copy a type of a dependency or flow into a dependency's type slot. Import and derive from that type.
- `hand-written-names`: a list of names is written by hand where the names can be read from their source. Derive the list.

`hime5 report` (never run in `verify`, `pre-push`, or `stop` hooks, and always exiting `0`) reports similar or matching shapes (`interface`, object `type`, `Schema.Struct`), equal finite value sets across different concept ids (including numeric coincidences), sites where an owner's literal value is written in a non-owner type position such as `string` or `number`, and `@hime5-distinct` allowances with their rationale.

Do not turn a check off with a comment or a config. When a finding is wrong, fix hime5.
