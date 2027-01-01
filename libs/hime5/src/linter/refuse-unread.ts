import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect } from "effect";

import type { ToolError } from "#/tool-error.ts";

/** @internal */
export const refuseUnread = (
  { unread, faults }: { readonly unread: readonly string[]; readonly faults: readonly string[] },
  asked: readonly string[],
): Effect.Effect<void, ToolError> =>
  Arr.match(Arr.intersection(unread, asked), {
    onEmpty: () => Effect.void,
    onNonEmpty: (files) =>
      Effect.fail(
        checksFailed(
          `対象の TypeScript ファイル ${String(files.length)} 個を読めない。構文の誤りと読めない tsconfig.json は直し、残りは tsconfig.json の include に足すか、ignores で外す (references の先は読まない)`,
          [...files, ...faults],
        ),
      ),
  });
