import { checksFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Predicate, Schema, pipe } from "effect";

import { answerOf } from "#/native.ts";
import { isTypeScriptFile } from "#/source-files.ts";
import { toolName } from "#/tool-name.ts";
import type { Concepts } from "#/types.ts";

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 hime5.reading.reading */
export interface Reading extends Concepts {
  readonly files: readonly string[];
}

const isAnswer = (value: unknown): value is Omit<Reading, "root"> =>
  Predicate.hasProperty(value, "files");

/** @hime5 hime5.reading.answer-json */
const AnswerJson = Schema.fromJsonString(Schema.declare(isAnswer));

/** @internal */
export const readRepository = (root: string): Effect.Effect<Reading, ToolError> =>
  answerOf((native) => native.read(root)).pipe(
    Effect.flatMap(Schema.decodeEffect(AnswerJson)),
    Effect.map((answer) => ({ root, ...answer })),
  );

/** @internal */
export const refuseUnread = (
  read: readonly string[],
  targets: readonly string[],
): Effect.Effect<void, ToolError> => {
  const files = new Set(read);
  const sources = pipe(targets, Arr.filter(isTypeScriptFile));
  const isRead = pipe(
    sources,
    Arr.some((file) => files.has(file)),
  );
  if (isRead || Arr.isReadonlyArrayEmpty(sources)) {
    return Effect.void;
  }
  return Effect.fail(
    checksFailed(
      `${toolName()}: 対象の TypeScript ファイル ${String(sources.length)} 個を読む tsconfig.json が無い\n  tsconfig.json の include を確かめる (references の先は読まない)`,
    ),
  );
};
