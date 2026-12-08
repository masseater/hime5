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

/** @hime5 hime5.cache.concepts-cache-directory Path under the repository where per-project concept analyses are cached. */
const CACHE_DIRECTORY = [...TOOL_CACHE, "concepts"] as const;

/** @hime5 hime5.cache.entry-suffix File extension of a cached analysis entry. */
const CACHE_SUFFIX = ".json";

/** @hime5 hime5.cache.empty-text Replacement that strips the repository root from paths, and the text hashed for a missing file. */
const EMPTY = "";

/** @hime5 hime5.cache.field-separator NUL character joining a file name to its digest and the parts of the salt, since it cannot occur in either. */
const FIELD_SEPARATOR = "\0";

/** @hime5 hime5.cache.line-separator Newline joining the inputs hashed into a cache key. */
const LINE_SEPARATOR = "\n";

const ValueSchema = Schema.Union([Schema.String, Schema.Finite]);

const Strings = Schema.Array(Schema.String);

const ScopeSchema = Schema.Struct({ name: Schema.String, dependencies: Strings });

const FileLiteralsSchema = Schema.Struct({
  scope: ScopeSchema,
  file: Schema.String,
  values: Strings,
  imports: Strings,
});

const UnownedSiteSchema = Schema.Struct({
  scope: ScopeSchema,
  file: Schema.String,
  start: Schema.Int,
  line: Schema.Int,
  column: Schema.Int,
  values: Schema.Array(ValueSchema),
});

const AnalysisSchema = Schema.Struct({
  problems: ProblemList,
  unowned: Schema.Array(UnownedSiteSchema),
  literals: Schema.Array(FileLiteralsSchema),
});

export type Analysis = typeof AnalysisSchema.Type;

export type Hasher = (text: string) => Effect.Effect<string>;

export type FileDigest = (file: string) => Effect.Effect<string, never, RepositoryFiles>;

export interface AnalysisCache {
  readonly root: string;
  readonly directory: string;
  readonly salt: string;
  readonly digestFile: FileDigest;
  readonly hash: Hasher;
}

/** @hime5 hime5.cache.hasher Hash function of the repository file service, used for every cache digest. */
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

const entryFile = (cache: AnalysisCache, key: string): string =>
  `${cache.directory}/${key}${CACHE_SUFFIX}`;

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
