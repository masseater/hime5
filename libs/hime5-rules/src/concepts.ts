import { definePlugin } from "@r_masseater/hime5";
import type { hime5 } from "@r_masseater/hime5";

import {
  conceptTag,
  duplicateValueSet,
  handWrittenNames,
  libraryShape,
  libraryValueSet,
  ownedLiteral,
  ownerAnnotation,
  ownerExtension,
  ownerValueSet,
} from "#/rules.ts";

type Hime5Settings = ReturnType<typeof hime5>["settings"]["Type"];

type Plugin = Parameters<typeof definePlugin>[0];

/** @hime5 hime5-rules.concepts.concepts-plugin */
const CONCEPTS: Plugin = definePlugin({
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
  },
});

export const concepts = (): Hime5Settings => ({
  plugins: { concepts: CONCEPTS },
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
  },
});
