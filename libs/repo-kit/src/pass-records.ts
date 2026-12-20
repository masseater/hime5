import { Array as Arr, Effect, Option } from "effect";

import { RepositoryFiles } from "./repository-files.ts";

/** @hime5 repo-kit.pass-records.unreadable */
const UNREADABLE = "";

/** @hime5 repo-kit.pass-records.field-separator */
const FIELD_SEPARATOR = "\0";

/** @hime5 repo-kit.pass-records.line-separator */
const LINE_SEPARATOR = "\n";

/** @hime5 repo-kit.pass-records.named-file */
export type NamedFile = readonly [name: string, file: string];

export const contentKey = Effect.fn(function* contentKey(
  salt: readonly string[],
  named: readonly NamedFile[],
) {
  const files = yield* RepositoryFiles;
  const entries = yield* Effect.forEach(
    named,
    ([name, file]) =>
      files
        .hashFile(file)
        .pipe(
          Effect.map(
            (found) => `${name}${FIELD_SEPARATOR}${Option.getOrElse(found, () => UNREADABLE)}`,
          ),
        ),
    { concurrency: 1 },
  );
  return yield* files.hash(Arr.join([...salt, ...entries], LINE_SEPARATOR));
});
