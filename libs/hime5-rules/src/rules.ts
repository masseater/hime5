import { defineRule } from "@r_masseater/hime5";
import type { Rule } from "@r_masseater/hime5";
import { Array as Arr, pipe } from "effect";

const reporting = (name: string, description: string): Rule =>
  defineRule({
    meta: { description },
    check: ({ problems }) =>
      pipe(
        problems,
        Arr.filter(({ rule }) => rule === name),
      ),
  });

/** @hime5 hime5-rules.rules.concept-tag */
export const conceptTag = reporting(
  "concept-tag",
  "Every module-scope constant that holds a value and every type that no value derives names its concept with one @hime5 tag",
);

/** @hime5 hime5-rules.rules.owner-annotation */
export const ownerAnnotation = reporting(
  "owner-annotation",
  "A concept id is defined once, and an @hime5 or @hime5-distinct tag sits where it can be read",
);

/** @hime5 hime5-rules.rules.owner-value-set */
export const ownerValueSet = reporting(
  "owner-value-set",
  "A finite value set is written only by the constant that owns it, and every other place derives from that owner",
);

/** @hime5 hime5-rules.rules.owner-extension */
export const ownerExtension = reporting(
  "owner-extension",
  "A value set that extends an owner's value set is built from that owner",
);

/** @hime5 hime5-rules.rules.owned-literal */
export const ownedLiteral = reporting(
  "owned-literal",
  "A literal that an owner holds is written through the owner, not spelled again",
);

/** @hime5 hime5-rules.rules.duplicate-value-set */
export const duplicateValueSet = reporting(
  "duplicate-value-set",
  "Two untagged places do not write the same finite value set",
);

/** @hime5 hime5-rules.rules.hand-written-names */
export const handWrittenNames = reporting(
  "hand-written-names",
  "A list of names is derived from the declarations that already hold them, not written by hand",
);

/** @hime5 hime5-rules.rules.library-value-set */
export const libraryValueSet = reporting(
  "library-value-set",
  "A value set that a dependency already defines is taken from the dependency",
);

/** @hime5 hime5-rules.rules.library-shape */
export const libraryShape = reporting(
  "library-shape",
  "An object shape that a dependency already defines is taken from the dependency",
);

/** @hime5 hime5-rules.rules.glossary-literal-only */
export const glossaryLiteralOnly = reporting(
  "glossary-literal-only",
  "The glossary package holds only exported literal constants and types made of literals",
);
