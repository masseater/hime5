# Dependency types and hand-written name lists

These findings compare the code with values and shapes that the repository does not own as `@hime5` concepts: the types of installed packages, and names that other modules, directories or types already declare.

## library-value-set: a union restates a dependency type

`The values "asc" | "desc" restate a dependency type: ...` means a package that the workspace depends on exports a type with these values. Import that type and select from it, so that a new value in the package reaches this code:

```ts
import type { Order } from "sorter";

export type Ascending = Extract<Order, "asc">;
```

A type does not exist at run time, so a list cannot be built from it. Tie the list to the type instead, and the compiler rejects a value that the package drops:

```ts
export const DIRECTIONS = ["asc", "desc"] as const satisfies readonly Order[];
```

Passing a literal such as `sort("asc")` to the package's own function is fine. Only sets that restate the package's type are reported.

## library-shape: an object type copies a dependency type

`This shape copies <type>. Use the library type instead of copying it.` means the properties are exactly the package type's: use the type itself. When the message says `Derive it from the library type, for example with Pick`, keep the properties you need with `Pick` or drop the others with `Omit`:

```ts
import type { Page } from "sorter";

export type Window = Pick<Page, "order" | "limit" | "offset">;
```

A schema constant that copies the shape is reported the same way. Tie it to the library type with a type annotation or `satisfies` whose type is built from that type, so that the compiler fails when the two drift. Types that only augment a package type (`declare module "sorter" { interface Style extends ... }`) are not reported.

## hand-written-names: a list repeats names declared elsewhere

The message says why the list is a copy and what to derive it from. A concept id on the list settles only `they are a part of`, because for the other reasons adding one name would still mean editing two places:

- `are each written in another module`: each name is a constant of another module, such as `export const RULE = "alpha-check"` in one file per check. Build the list from those constants (`[ALPHA, BETA] as const`), or replace the list with a union type that has an `@hime5` id and give each constant that type (`export const RULE: RuleName = "alpha-check"`).
- `they are a part of <list> at <file>:<line>`: the names are a subset of another list in the same module, or in a module that this one imports or that imports it. Name the list once and select with `Extract` or `Exclude`.
- `they enumerate the entries of <directory>`: the names are the entries of a directory. Find them with a glob, or derive them from the declaration that names them.
- `are workspace packages`: derive the names from the workspace manifests or from a property that each package declares.
- `are types that the language or a package declares`: the names are type names such as `HTMLElement` or a package's interfaces. Decide by where each type is declared in the code that reads the list, so a new type does not need a new entry.

A plain array of texts inside a function is reported only when its names are types that the language or a package declares, while an `as const` array and a union type are compared wherever they stand. Single names inside records of data (`[{ effort: "low" }]`) are not lists and are never reported. Lists in test files are not reported either.
