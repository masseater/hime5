import type { valueKey } from "@r_masseater/repo-kit/values";

export {
  finiteOrObjectValuesOf,
  finiteValuesOf,
  formatValues,
  isSubsetOf,
  literalUnionOf,
  objectValuesOf,
  sameValues,
  schemaTypeOf,
  valueKey,
  vocabularyOf,
} from "@r_masseater/repo-kit/values";

export type Value = Parameters<typeof valueKey>[0];
