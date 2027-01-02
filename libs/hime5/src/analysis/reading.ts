import { Effect, Schema } from "effect";

import { SharedConstants } from "#/shared-constants.ts";
import { Answer } from "#/types.ts";

import { answerOf } from "./native.ts";

/** @hime5 hime5.reading.answer-json */
const AnswerJson = Schema.fromJsonString(Answer);

/** @hime5 hime5.reading.shared-constants-json */
const SharedConstantsJson = Schema.fromJsonString(SharedConstants);

/** @internal */
export const readRepository = Effect.fn(function* readRepository(
  root: string,
  sharedConstants: typeof SharedConstants.Type = {},
  reported: readonly string[] = [],
) {
  const constants = yield* Schema.encodeEffect(SharedConstantsJson)(sharedConstants);
  const text = yield* answerOf((native) => native.read(root, constants, reported));
  const answer = yield* Schema.decodeEffect(AnswerJson)(text);
  return { root, ...answer };
});
