import { Array as Arr, Effect, Option, pipe } from "effect";

import { RepositoryFiles } from "./repository-files.ts";

/** @hime5 repo-kit.pass-records.passed Content of a record that marks a check as passed for some inputs. */
const PASSED = "";

/** @hime5 repo-kit.pass-records.unreadable Stands for a file that cannot be read when hashing inputs. */
const UNREADABLE = "";

/** @hime5 repo-kit.pass-records.field-separator Separates a name from its content in the hashed inputs. */
const FIELD_SEPARATOR = "\0";

/** @hime5 repo-kit.pass-records.line-separator Separates entries in the hashed inputs. */
const LINE_SEPARATOR = "\n";

export interface Records {
  readonly directory: string;
  readonly passed: readonly string[];
}

export type NamedFile = readonly [name: string, file: string];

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

export const recordsIn = Effect.fn("recordsIn")(function* recordsIn(directory: string) {
  const files = yield* RepositoryFiles;
  const present = yield* files.readDirectory(directory);
  return { directory, passed: present } satisfies Records;
});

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
