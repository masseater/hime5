import { definePlugin } from "@r_masseater/hime5";
import type { Hime5Settings, Plugin } from "@r_masseater/hime5";

import {
  conceptTag,
  duplicateValueSet,
  glossaryLiteralOnly,
  handWrittenNames,
  libraryShape,
  libraryValueSet,
  ownedLiteral,
  ownerAnnotation,
  ownerExtension,
  ownerValueSet,
} from "#/rules.ts";

/** @hime5 hime5-rules.concepts.concepts-plugin */
export const conceptsPlugin: Plugin = definePlugin({
  rules: {
    "concept-tag": conceptTag,
    "owner-annotation": ownerAnnotation,
    "owner-value-set": ownerValueSet,
    "owner-extension": ownerExtension,
    "owned-literal": ownedLiteral,
    "duplicate-value-set": duplicateValueSet,
    "hand-written-names": handWrittenNames,
    "library-value-set": libraryValueSet,
    "library-shape": libraryShape,
    "glossary-literal-only": glossaryLiteralOnly,
  },
});

export const concepts = (): Hime5Settings => ({
  plugins: { concepts: conceptsPlugin },
  rules: {
    "concepts/concept-tag": "error",
    "concepts/owner-annotation": "error",
    "concepts/owner-value-set": "error",
    "concepts/owner-extension": "error",
    "concepts/owned-literal": "error",
    "concepts/duplicate-value-set": "error",
    "concepts/hand-written-names": "error",
    "concepts/library-value-set": "error",
    "concepts/library-shape": "error",
    "concepts/glossary-literal-only": "error",
  },
});
