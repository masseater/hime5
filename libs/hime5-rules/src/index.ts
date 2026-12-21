import type { Hime5Settings } from "@r_masseater/hime5";

import { concepts } from "#/concepts.ts";

export { concepts, conceptsPlugin } from "#/concepts.ts";
export {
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

export const recommended = (): Hime5Settings => ({ extends: [concepts()] });
