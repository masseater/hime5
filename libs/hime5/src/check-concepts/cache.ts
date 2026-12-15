import { inSqliteStore } from "@r_masseater/node-repo/sqlite-store";
import { ProblemList } from "@r_masseater/repo-kit/problem";
import { implementationFingerprint } from "@r_masseater/repo-kit/project";
import type { ProjectInputs } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Schema,
  SchemaTransformation,
  String as Str,
  pipe,
} from "effect";
import type { KeyValueStore } from "effect/persistence";

import { TOOL_CACHE } from "#/check-concepts/cache-directory.ts";

/** @hime5 hime5.cache.concepts-cache-directory */
const CACHE_DIRECTORY = [...TOOL_CACHE, "concepts"] as const;

/** @hime5 hime5.cache.store-file */
const STORE_FILE = "analyses.db";

/** @hime5 hime5.cache.empty-text */
const EMPTY = "";

/** @hime5 hime5.cache.field-separator */
const FIELD_SEPARATOR = "\0";

/** @hime5 hime5.cache.line-separator */
const LINE_SEPARATOR = "\n";

/** @hime5 hime5.cache.value-schema */
const ValueSchema = Schema.Union([Schema.String, Schema.Finite]);

/** @hime5 hime5.cache.strings-schema */
const Strings = Schema.Array(Schema.String);

/** @hime5 hime5.cache.scope-schema */
const ScopeSchema = Schema.Struct({ name: Schema.String, dependencies: Strings });

/** @hime5 hime5.cache.file-literals-schema */
const FileLiteralsSchema = Schema.Struct({
  scope: ScopeSchema,
  file: Schema.String,
  values: Strings,
  imports: Strings,
});

/** @hime5 hime5.cache.unowned-site-schema */
const UnownedSiteSchema = Schema.Struct({
  scope: ScopeSchema,
  file: Schema.String,
  start: Schema.Int,
  line: Schema.Int,
  column: Schema.Int,
  values: Schema.Array(ValueSchema),
});

/** @hime5 hime5.cache.analysis-schema */
const AnalysisSchema = Schema.Struct({
  problems: ProblemList,
  unowned: Schema.Array(UnownedSiteSchema),
  literals: Schema.Array(FileLiteralsSchema),
});

export type Analysis = typeof AnalysisSchema.Type;

/** @hime5 hime5.cache.hasher-type */
export type Hasher = (text: string) => Effect.Effect<string>;

/** @hime5 hime5.cache.file-digest */
export type FileDigest = (file: string) => Effect.Effect<string, never, RepositoryFiles>;

/** @hime5 hime5.cache.analysis-cache */
export interface AnalysisCache {
  readonly root: string;
  readonly directory: string;
  readonly salt: string;
  readonly digestFile: FileDigest;
  readonly hash: Hasher;
}

/** @hime5 hime5.cache.hasher */
const hasher = Effect.gen(function* currentHasher() {
  const files = yield* RepositoryFiles;
  const hash: Hasher = files.hash;
  return hash;
});

const entryOf = (file: string, found: string): string => `${file}${FIELD_SEPARATOR}${found}`;

const fileDigest = (hash: Hasher): FileDigest => {
  const digests = new Map<string, string>();
  return (file) =>
    Option.match(Option.fromUndefinedOr(digests.get(file)), {
      onSome: Effect.succeed,
      onNone: () =>
        Effect.gen(function* readDigest() {
          const files = yield* RepositoryFiles;
          const text = yield* files.readFile(file);
          const found = yield* hash(Option.getOrElse(text, () => EMPTY));
          digests.set(file, found);
          return found;
        }),
    });
};

const digestEntries =
  (digestFile: FileDigest) =>
  (
    named: readonly (readonly [string, string])[],
  ): Effect.Effect<readonly string[], never, RepositoryFiles> =>
    Effect.forEach(
      named,
      ([name, file]) => digestFile(file).pipe(Effect.map((found) => entryOf(name, found))),
      { concurrency: 1 },
    );

export const analysisCache = Effect.fn("analysisCache")(function* analysisCache(
  root: string,
  owners: string,
) {
  const files = yield* RepositoryFiles;
  const hash = yield* hasher;
  const fingerprint = yield* implementationFingerprint(import.meta.filename);
  const salt = yield* hash(
    Arr.join([fingerprint, Str.replaceAll(root, EMPTY)(owners)], FIELD_SEPARATOR),
  );
  return {
    root,
    directory: files.join(root, ...CACHE_DIRECTORY),
    salt,
    digestFile: fileDigest(hash),
    hash,
  } satisfies AnalysisCache;
});

export const keyOf =
  (cache: AnalysisCache) =>
  (configPath: string, inputs: ProjectInputs): Effect.Effect<string, never, RepositoryFiles> =>
    Effect.gen(function* deriveKey() {
      const files = yield* RepositoryFiles;
      const entries = yield* digestEntries(cache.digestFile)(
        pipe(
          inputs.files,
          Arr.map((file) => [file, files.join(cache.root, file)] as const),
        ),
      );
      const header = [
        cache.salt,
        files.relative(cache.root, configPath),
        Str.replaceAll(cache.root, EMPTY)(inputs.options),
      ];
      return yield* cache.hash(
        Arr.join([...header, ...inputs.dependencies, ...entries], LINE_SEPARATOR),
      );
    });

const moved =
  (move: (file: string) => string) =>
  (analysis: Analysis): Analysis => ({
    problems: pipe(
      analysis.problems,
      Arr.map((problem) => ({ ...problem, file: move(problem.file) })),
    ),
    unowned: pipe(
      analysis.unowned,
      Arr.map((site) => ({ ...site, file: move(site.file) })),
    ),
    literals: pipe(
      analysis.literals,
      Arr.map((found) => ({
        ...found,
        file: move(found.file),
        imports: pipe(found.imports, Arr.map(move)),
      })),
    ),
  });

const portableOf = (
  cache: AnalysisCache,
  files: typeof RepositoryFiles.Service,
): SchemaTransformation.Transformation<Analysis, Analysis> =>
  SchemaTransformation.transform({
    decode: moved((file) => files.resolve(cache.root, file)),
    encode: moved((file) => files.relative(cache.root, file)),
  });

const codecOf = (
  cache: AnalysisCache,
): Effect.Effect<Schema.Codec<Analysis, string>, never, RepositoryFiles> =>
  Effect.gen(function* buildCodec() {
    const files = yield* RepositoryFiles;
    const portable = AnalysisSchema.pipe(Schema.decodeTo(AnalysisSchema, portableOf(cache, files)));
    return Schema.fromJsonString(portable);
  });

/** @hime5 hime5.cache.analyses */
export interface Analyses {
  readonly read: (key: string) => Effect.Effect<Option.Option<Analysis>, never, RepositoryFiles>;
  readonly write: (key: string, analysis: Analysis) => Effect.Effect<void, never, RepositoryFiles>;
  readonly prune: (kept: readonly string[]) => Effect.Effect<void>;
}

const readOf =
  (cache: AnalysisCache, store: KeyValueStore.KeyValueStore): Analyses["read"] =>
  (key) =>
    Effect.gen(function* readCached() {
      const codec = yield* codecOf(cache);
      const text = yield* store.get(key).pipe(Effect.option);
      const present = pipe(
        text,
        Option.flatMap((found) => Option.fromUndefinedOr(found)),
      );
      return yield* Option.match(present, {
        onNone: () => Effect.succeedNone,
        onSome: (found) => Schema.decodeEffect(codec)(found).pipe(Effect.option),
      });
    });

const writeOf =
  (cache: AnalysisCache, store: KeyValueStore.KeyValueStore): Analyses["write"] =>
  (key, analysis) =>
    Effect.gen(function* writeCached() {
      const codec = yield* codecOf(cache);
      const text = yield* Schema.encodeEffect(codec)(analysis).pipe(Effect.option);
      yield* Option.match(text, {
        onNone: () => Effect.void,
        onSome: (found) => store.set(key, found).pipe(Effect.ignore),
      });
    });

const pruneOf =
  (store: KeyValueStore.KeyValueStore): Analyses["prune"] =>
  (kept) =>
    Effect.gen(function* pruneCached() {
      const keep = new Set(kept);
      const present = yield* store.keys.pipe(Effect.orElseSucceed((): readonly string[] => []));
      yield* Effect.forEach(
        pipe(
          present,
          Arr.filter((key) => !keep.has(key)),
        ),
        (key) => store.remove(key).pipe(Effect.ignore),
        { concurrency: 1, discard: true },
      );
    });

export const withAnalyses =
  (cache: AnalysisCache) =>
  <Value, Failure, Requirements>(
    use: (analyses: Analyses) => Effect.Effect<Value, Failure, Requirements>,
  ): Effect.Effect<Value, Failure, Requirements> =>
    inSqliteStore({ file: `${cache.directory}/${STORE_FILE}` }, (store) =>
      use({
        read: readOf(cache, store),
        write: writeOf(cache, store),
        prune: pruneOf(store),
      }),
    ).pipe(Effect.catchTag("SqlError", Effect.die));
