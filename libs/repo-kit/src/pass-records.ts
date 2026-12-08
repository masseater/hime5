import { Array as Arr, Effect, Option, pipe } from "effect";

import { RepositoryFiles } from "./repository-files.ts";

/**
 * Content of a record that marks a check as passed for some inputs.
 * @hime5 repo-kit.pass-records.passed
 */
const PASSED = "";

/**
 * Stands for a file that cannot be read when hashing inputs.
 * @hime5 repo-kit.pass-records.unreadable
 */
const UNREADABLE = "";

/**
 * Separates a name from its content in the hashed inputs.
 * @hime5 repo-kit.pass-records.field-separator
 */
const FIELD_SEPARATOR = "\0";

/**
 * Separates entries in the hashed inputs.
 * @hime5 repo-kit.pass-records.line-separator
 */
const LINE_SEPARATOR = "\n";

/** The directory of pass records and the keys it holds. */
export interface Records {
  readonly directory: string;
  readonly passed: readonly string[];
}

/** A file hashed into a key, with the name that stands for it. */
export type NamedFile = readonly [name: string, file: string];

/**
 * Hashes the content of files and extra inputs into a key, so a pass can be reused when nothing
 * changed.
 */
export const contentKey = Effect.fn("contentKey")(function* contentKey(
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

/** Reads the pass records a directory holds. */
export const recordsIn = Effect.fn("recordsIn")(function* recordsIn(directory: string) {
  const files = yield* RepositoryFiles;
  const present = yield* files.readDirectory(directory);
  return { directory, passed: present } satisfies Records;
});

/** Removes the pass records whose keys are no longer current. */
export const keepOnly = Effect.fn("keepOnly")(function* keepOnly(
  records: Records,
  keys: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const stale = pipe(
    records.passed,
    Arr.filter((key) => !Arr.contains(keys, key)),
  );
  yield* Effect.forEach(stale, (key) => files.removeFile(files.join(records.directory, key)), {
    concurrency: 1,
    discard: true,
  });
  yield* Effect.forEach(
    keys,
    (key) => files.writeFile(files.join(records.directory, key), PASSED),
    { concurrency: 1, discard: true },
  );
});
