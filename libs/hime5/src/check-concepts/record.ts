import { openWorkspace } from "@r_masseater/repo-kit/project";
import type { SourceCheck } from "@r_masseater/repo-kit/project";
import { cacheDirectoryOf, RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Schema } from "effect";

import { TOOL_NAME } from "#/tool-name.ts";

import { projectFactsAt } from "./check.ts";
import { projectFactsJson } from "./facts.ts";

/** @hime5 hime5.record.facts-directory */
const FACTS_DIRECTORY = "facts";

/** @hime5 hime5.record.facts-suffix */
const FACTS_SUFFIX = ".json";

/** @hime5 hime5.record.request */
export interface RecordRequest {
  readonly root: string;
  readonly configs: readonly string[];
  readonly sourceChecks: readonly SourceCheck[];
}

export const factsFileOf = Effect.fn(function* factsFileOf(root: string, config: string) {
  const files = yield* RepositoryFiles;
  return files.join(
    root,
    ...cacheDirectoryOf(TOOL_NAME),
    FACTS_DIRECTORY,
    `${files.relative(root, config)}${FACTS_SUFFIX}`,
  );
});

export const recordProjectFacts = Effect.fn(function* recordProjectFacts({
  root,
  configs,
  sourceChecks,
}: RecordRequest) {
  const files = yield* RepositoryFiles;
  const workspace = yield* openWorkspace(root);
  const codec = yield* projectFactsJson(root);
  const record = Effect.fn(function* record(config: string) {
    const facts = yield* projectFactsAt(workspace, sourceChecks)(config);
    const text = yield* Schema.encodeEffect(codec)(facts).pipe(Effect.orDie);
    const file = yield* factsFileOf(root, config);
    yield* files.writeFile(file, text);
  });
  yield* Effect.forEach(configs, record, { concurrency: 1, discard: true });
}, Effect.scoped);
