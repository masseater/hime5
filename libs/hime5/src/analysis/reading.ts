import { Effect, Predicate, Schema } from "effect";

import { SharedConstants } from "#/shared-constants.ts";
import type { ToolError } from "#/tool-error.ts";
import type { Concepts } from "#/types.ts";

import { answerOf } from "./native.ts";

/** @hime5 hime5.reading.reading */
interface Reading extends Concepts {
  readonly unread: readonly string[];
  readonly faults: readonly string[];
}

const isAnswer = (value: unknown): value is Omit<Reading, "root"> =>
  Predicate.hasProperty(value, "unread");

/** @hime5 hime5.reading.answer-json */
const AnswerJson = Schema.fromJsonString(Schema.declare(isAnswer));

/** @hime5 hime5.reading.shared-constants-json */
const SharedConstantsJson = Schema.fromJsonString(SharedConstants);

/** @internal */
export const readRepository = (
  root: string,
  sharedConstants: typeof SharedConstants.Type = {},
  reported: readonly string[] = [],
): Effect.Effect<Reading, ToolError> =>
  Effect.gen(function* read() {
    const constants = yield* Schema.encodeEffect(SharedConstantsJson)(sharedConstants);
    const text = yield* answerOf((native) => native.read(root, constants, reported));
    const answer = yield* Schema.decodeEffect(AnswerJson)(text);
    return { root, ...answer };
  });
