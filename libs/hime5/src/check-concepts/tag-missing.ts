import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Record as Rec,
  String as Str,
  Struct,
  pipe,
} from "effect";

import type { ProjectFacts } from "./facts.ts";
import { projectFactsInParallel } from "./incremental.ts";
import type { MissingTag } from "./tag-changes.ts";
import { applyFixes } from "./tag-edits.ts";
import type { TagFix } from "./tag-edits.ts";
import { assignedTags, byPlace } from "./tag-fixes.ts";
import type { SkippedTag } from "./tag-fixes.ts";

export type TaggedDeclaration = Pick<MissingTag, "conceptId" | "file" | "line" | "name">;

/** @hime5 hime5.check-concepts.tag-missing.skipped-declaration */
export interface SkippedDeclaration extends TaggedDeclaration {
  readonly reason: string;
}

/** @hime5 hime5.check-concepts.tag-missing.tag-missing-result */
export interface TagMissingResult {
  readonly tagged: readonly TaggedDeclaration[];
  readonly skipped: readonly SkippedDeclaration[];
}

/** @hime5 hime5.check-concepts.tag-missing.changed-since */
const CHANGED_SINCE =
  "the file on disk is no longer the text that was read, so run the command again";

/** @hime5 hime5.check-concepts.tag-missing.byte-order-mark */
const BYTE_ORDER_MARK = "\uFEFF";

/** @hime5 hime5.check-concepts.tag-missing.stored-text */
interface StoredText {
  readonly mark: string;
  readonly text: string;
}

const decoded = Option.liftThrowable((bytes: Uint8Array) =>
  new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(bytes),
);

const storedTextOf = (all: string): StoredText => {
  if (Str.startsWith(BYTE_ORDER_MARK)(all)) {
    return { mark: BYTE_ORDER_MARK, text: Str.slice(BYTE_ORDER_MARK.length)(all) };
  }
  return { mark: "", text: all };
};

const textReadAs = Effect.fn(function* textReadAs(file: string, digest: string) {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* RepositoryFiles;
  const bytes = yield* fs.readFile(file).pipe(Effect.option);
  const stored = pipe(bytes, Option.flatMap(decoded), Option.map(storedTextOf));
  const found = yield* files.hash(
    pipe(
      stored,
      Option.map(({ text }) => text),
      Option.getOrElse(() => ""),
    ),
  );
  return stored.pipe(Option.filter(() => found === digest));
});

const fixesOf = (tags: readonly MissingTag[]): readonly TagFix[] =>
  pipe(
    tags,
    Arr.flatMap(({ fix }) => Option.toArray(fix)),
  );

const changedTags = (tags: readonly MissingTag[]): readonly SkippedTag[] =>
  pipe(
    tags,
    Arr.map((tag) => ({ tag, reason: CHANGED_SINCE })),
  );

const writeFileTags = Effect.fn(function* writeFileTags(
  tags: Arr.NonEmptyReadonlyArray<MissingTag>,
) {
  const fs = yield* FileSystem.FileSystem;
  const { file, digest } = Arr.headNonEmpty(tags);
  const stored = yield* textReadAs(file, digest);
  if (Option.isNone(stored)) {
    return changedTags(tags);
  }
  const { mark, text } = stored.value;
  yield* fs.writeFileString(file, `${mark}${applyFixes(text, fixesOf(tags))}`);
  return [];
});

const declarationOf = ({ file, line, name, conceptId }: MissingTag): TaggedDeclaration => ({
  file,
  line,
  name,
  conceptId,
});

const skippedOf = ({ tag, reason }: SkippedTag): SkippedDeclaration =>
  Struct.assign(declarationOf(tag), { reason });

/** @internal */
export const writeMissingTags = Effect.fn(function* writeMissingTags(
  facts: readonly ProjectFacts[],
) {
  const { tagged, skipped } = assignedTags(facts);
  const changed = yield* Effect.forEach(
    Rec.values(Arr.groupBy(tagged, ({ file, digest }) => `${digest} ${file}`)),
    writeFileTags,
    { concurrency: 1 },
  );
  const unwritten = Arr.flatten(changed);
  const left = new Set(
    pipe(
      unwritten,
      Arr.map(({ tag }) => tag),
    ),
  );
  return {
    tagged: pipe(
      tagged,
      Arr.filter((tag) => !left.has(tag)),
      Arr.map(declarationOf),
    ),
    skipped: pipe(
      [...skipped, ...unwritten],
      Arr.sortWith(({ tag }) => tag, byPlace),
      Arr.map(skippedOf),
    ),
  } satisfies TagMissingResult;
});

/** @stability experimental */
export const tagMissing = Effect.fn(function* tagMissing(root: string) {
  const facts = yield* projectFactsInParallel(root);
  return yield* writeMissingTags(facts);
});
