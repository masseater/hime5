import { Effect, Predicate, Schema } from "effect";

import type { ToolError } from "#/tool-error.ts";
import type { Concepts } from "#/types.ts";

import { answerOf } from "./native.ts";

/** @hime5 hime5.reading.reading */
interface Reading extends Concepts {
  readonly unread: readonly string[];
}

const isAnswer = (value: unknown): value is Omit<Reading, "root"> =>
  Predicate.hasProperty(value, "unread");

/** @hime5 hime5.reading.answer-json */
const AnswerJson = Schema.fromJsonString(Schema.declare(isAnswer));

/** @internal */
export const readRepository = (root: string): Effect.Effect<Reading, ToolError> =>
  Effect.gen(function* read() {
    const text = yield* answerOf((native) => native.read(root));
    const answer = yield* Schema.decodeEffect(AnswerJson)(text);
    return { root, ...answer };
  });
