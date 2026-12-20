import { Array as Arr, Option, pipe } from "effect";

import type { Concept, Owner, OwnerScan } from "#/check-concepts/index.ts";
import type { ConceptEntry, ConceptList, OwnerEntry } from "#/types.ts";

const entryOf = (concept: Concept, relative: (file: string) => string): ConceptEntry => ({
  id: concept.conceptId,
  name: concept.name,
  file: relative(concept.file),
  line: concept.line,
  column: concept.column,
  ...Option.match(concept.packageName, {
    onNone: () => ({}),
    onSome: (name) => ({ package: name }),
  }),
  upstream: concept.upstream === true,
});

const ownerEntryOf = (owner: Owner, relative: (file: string) => string): OwnerEntry => ({
  ...entryOf(owner, relative),
  values: owner.values,
  ...Option.match(Option.fromUndefinedOr(owner.distinctReason), {
    onNone: () => ({}),
    onSome: (reason) => ({ distinctReason: reason }),
  }),
});

export const conceptListOf = (
  scan: OwnerScan,
  relative: (file: string) => string,
): ConceptList => ({
  concepts: pipe(
    scan.concepts,
    Arr.map((concept) => entryOf(concept, relative)),
  ),
  owners: pipe(
    scan.owners,
    Arr.map((owner) => ownerEntryOf(owner, relative)),
  ),
});
