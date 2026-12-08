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

import { TOOL_CACHE } from "#/shared/lib/cache-directory.ts";

/**
 * Path under the repository where per-project concept analyses are cached.
 * @hime5 hime5.cache.concepts-cache-directory
 */
const CACHE_DIRECTORY = [...TOOL_CACHE, "concepts"] as const;

/**
 * File extension of a cached analysis entry.
 * @hime5 hime5.cache.entry-suffix
 */
const CACHE_SUFFIX = ".json";

/**
 * Replacement that strips the repository root from paths, and the text hashed for a missing file.
 * @hime5 hime5.cache.empty-text
 */
const EMPTY = "";

/**
 * NUL character joining a file name to its digest and the parts of the salt, since it cannot occur
 * in either.
 * @hime5 hime5.cache.field-separator
 */
const FIELD_SEPARATOR = "\0";

/**
 * Newline joining the inputs hashed into a cache key.
 * @hime5 hime5.cache.line-separator
 */
const LINE_SEPARATOR = "\n";

/** Literal value of an unowned site, a string or a finite number. */
const ValueSchema = Schema.Union([Schema.String, Schema.Finite]);

/** List of strings in the cached analysis. */
const Strings = Schema.Array(Schema.String);

/** Package a cached site belongs to and the packages it depends on. */
const ScopeSchema = Schema.Struct({ name: Schema.String, dependencies: Strings });

/** Cached literals and imports of one file. */
const FileLiteralsSchema = Schema.Struct({
  scope: ScopeSchema,
  file: Schema.String,
  values: Strings,
  imports: Strings,
});

/** Cached literal site with no owner, with its position and values. */
const UnownedSiteSchema = Schema.Struct({
  scope: ScopeSchema,
  file: Schema.String,
  start: Schema.Int,
  line: Schema.Int,
  column: Schema.Int,
  values: Schema.Array(ValueSchema),
});

/**
 * Shape of a cached project analysis, so a stale or corrupt entry fails to decode instead of being
 * trusted.
 */
const AnalysisSchema = Schema.Struct({
  problems: ProblemList,
  unowned: Schema.Array(UnownedSiteSchema),
  literals: Schema.Array(FileLiteralsSchema),
});

/** A project analysis as stored in the cache. */
export type Analysis = typeof AnalysisSchema.Type;

/** Digests text into a cache key part. */
export type Hasher = (text: string) => Effect.Effect<string>;

/** Digests a file's contents for the cache key. */
export type FileDigest = (file: string) => Effect.Effect<string, never, RepositoryFiles>;

/**
 * Where analyses are cached and how their keys are computed, salted by the implementation and the
 * owners.
 */
export interface AnalysisCache {
  readonly root: string;
  readonly directory: string;
  readonly salt: string;
  readonly digestFile: FileDigest;
  readonly hash: Hasher;
}

/**
 * Hash function of the repository file service, used for every cache digest.
 * @hime5 hime5.cache.hasher
 */
const hasher = Effect.gen(function* currentHasher() {
  const files = yield* RepositoryFiles;
  const hash: Hasher = files.hash;
  return hash;
});

/** Pairs a file name with its digest as one line of the key input. */
const entryOf = (file: string, found: string): string => `${file}${FIELD_SEPARATOR}${found}`;

/** Digests files, remembering each so a file shared by projects is read once. */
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

/** Digests named files one at a time into key lines. */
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

/**
 * Prepares the analysis cache of a repository, salted by the checker's implementation and the
 * owners so a change to either invalidates it.
 */
export const analysisCache = Effect.fn("analysisCache")(function* analysisCache(
  root: string,
  owners: string,
) {
  const files = yield* RepositoryFiles;
  const hash = yield* hasher;
  const fingerprint = yield* implementationFingerprint(import.meta.dirname);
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

/**
 * Cache key of a project from its config, compiler options, dependencies and the digest of every
 * input file.
 */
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

/**
 * Rewrites every file path in an analysis, used to store paths relative to the root and restore
 * them.
 */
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

/** Path of the cache file for a key. */
const entryFile = (cache: AnalysisCache, key: string): string =>
  `${cache.directory}/${key}${CACHE_SUFFIX}`;

/**
 * Transformation storing analysis paths relative to the repository root, so the cache survives a
 * moved checkout.
 */
const portableOf = (
  cache: AnalysisCache,
  files: typeof RepositoryFiles.Service,
): SchemaTransformation.Transformation<Analysis, Analysis> =>
  SchemaTransformation.transform({
    decode: moved((file) => files.resolve(cache.root, file)),
    encode: moved((file) => files.relative(cache.root, file)),
  });

/** JSON codec of cached analyses with root-relative paths. */
const codecOf = (
  cache: AnalysisCache,
): Effect.Effect<Schema.Codec<Analysis, string>, never, RepositoryFiles> =>
  Effect.gen(function* buildCodec() {
    const files = yield* RepositoryFiles;
    const portable = AnalysisSchema.pipe(Schema.decodeTo(AnalysisSchema, portableOf(cache, files)));
    return Schema.fromJsonString(portable);
  });

/** Reads a cached analysis, treating a missing or undecodable entry as absent. */
export const readAnalysis =
  (cache: AnalysisCache) =>
  (key: string): Effect.Effect<Option.Option<Analysis>, never, RepositoryFiles> =>
    Effect.gen(function* readCached() {
      const files = yield* RepositoryFiles;
      const codec = yield* codecOf(cache);
      const text = yield* files.readFile(entryFile(cache, key));
      return yield* Option.match(text, {
        onNone: () => Effect.succeedNone,
        onSome: (found) => Schema.decodeEffect(codec)(found).pipe(Effect.option),
      });
    });

/** Stores an analysis under its key, skipping it when it cannot be encoded. */
export const writeAnalysis =
  (cache: AnalysisCache) =>
  (key: string, analysis: Analysis): Effect.Effect<void, never, RepositoryFiles> =>
    Effect.gen(function* writeCached() {
      const files = yield* RepositoryFiles;
      const codec = yield* codecOf(cache);
      const text = yield* Schema.encodeEffect(codec)(analysis).pipe(Effect.option);
      yield* Option.match(text, {
        onNone: () => Effect.void,
        onSome: (found) => files.writeFile(entryFile(cache, key), found),
      });
    });

/** Deletes cached analyses whose keys are no longer in use. */
export const pruneAnalyses =
  (cache: AnalysisCache) =>
  (kept: readonly string[]): Effect.Effect<void, never, RepositoryFiles> =>
    Effect.gen(function* pruneCached() {
      const files = yield* RepositoryFiles;
      const keep = new Set(
        pipe(
          kept,
          Arr.map((key) => `${key}${CACHE_SUFFIX}`),
        ),
      );
      const present = yield* files.readDirectory(cache.directory);
      yield* pipe(
        present,
        Arr.filter((name) => !keep.has(name)),
        (items) =>
          Effect.forEach(items, (name) => files.removeFile(files.join(cache.directory, name)), {
            concurrency: 1,
          }),
        Effect.asVoid,
      );
    });
