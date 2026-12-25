import { checksFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Struct, pipe } from "effect";

import {
  combineOwnerScans,
  projectFactsInParallel,
  repositoryProblemsAt,
  withTagFixes,
} from "#/check-concepts/index.ts";
import { conceptListOf } from "#/concept-list.ts";
import { isTypeScriptFile } from "#/source-files.ts";
import { toolName } from "#/tool-name.ts";
import type { Concepts } from "#/types.ts";

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 hime5.reading.reading */
export interface Reading {
  readonly concepts: Concepts;
  readonly files: ReadonlySet<string>;
}

/** @internal */
export const readRepository = Effect.fn(function* readRepository(
  root: string,
  relative: (file: string) => string,
) {
  const facts = yield* projectFactsInParallel(root);
  const found = yield* repositoryProblemsAt(root, facts);
  const scans = pipe(facts, Arr.map(Struct.get("ownerScan")));
  const problems = pipe(
    withTagFixes(facts, found),
    Arr.map((problem) => ({ ...problem, file: relative(problem.file) })),
  );
  const files = pipe(facts, Arr.flatMap(Struct.get("files")), Arr.map(relative));
  return {
    concepts: { root, ...conceptListOf(combineOwnerScans(scans), relative), problems },
    files: new Set(files),
  } satisfies Reading;
});

/** @internal */
export const refuseUnread = (
  { files }: Reading,
  targets: readonly string[],
): Effect.Effect<void, ToolError> => {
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
