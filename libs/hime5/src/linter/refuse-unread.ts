import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect } from "effect";

import type { ToolError } from "#/tool-error.ts";

/** @internal */
export const refuseUnread = (
  unread: readonly string[],
  asked: readonly string[],
): Effect.Effect<void, ToolError> =>
  Arr.match(Arr.intersection(unread, asked), {
    onEmpty: () => Effect.void,
    onNonEmpty: (files) =>
      Effect.fail(
        checksFailed(
          `対象の TypeScript ファイル ${String(files.length)} 個を読む tsconfig.json が無い。tsconfig.json の include に足すか、ignores で外す (references の先は読まない)`,
          files,
        ),
      ),
  });
