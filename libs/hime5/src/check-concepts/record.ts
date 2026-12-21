import type { SourceCheck } from "@r_masseater/repo-kit/project";
import { cacheDirectoryOf, RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { UnitInputsJson } from "@r_masseater/repo-kit/results";
import type { Computed, UnitInputs } from "@r_masseater/repo-kit/results";
import { Effect, Option, Schema, pipe } from "effect";
import type { Cause } from "effect";

import { TOOL_NAME } from "#/tool-name.ts";

import { recordedFactsAt } from "./check.ts";
import { openConceptWorkspace } from "./concept-tags.ts";
import { projectFactsJson } from "./facts.ts";
import type { ProjectFacts } from "./facts.ts";

/** @hime5 hime5.record.facts-directory */
const FACTS_DIRECTORY = "facts";

/** @hime5 hime5.record.inputs-directory */
const INPUTS_DIRECTORY = "inputs";

/** @hime5 hime5.record.facts-suffix */
const FACTS_SUFFIX = ".json";

/** @hime5 hime5.record.request */
export interface RecordRequest {
  readonly root: string;
  readonly configs: readonly string[];
  readonly sourceChecks: readonly SourceCheck[];
}

const outputFileOf = Effect.fn(function* outputFileOf(
  root: string,
  config: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  return files.join(
    root,
    ...cacheDirectoryOf(TOOL_NAME),
    directory,
    `${files.relative(root, config)}${FACTS_SUFFIX}`,
  );
});

export const factsFileOf = (
  root: string,
  config: string,
): Effect.Effect<string, never, RepositoryFiles> => outputFileOf(root, config, FACTS_DIRECTORY);

export const inputsFileOf = (
  root: string,
  config: string,
): Effect.Effect<string, never, RepositoryFiles> => outputFileOf(root, config, INPUTS_DIRECTORY);

const writtenInputs = (
  root: string,
  config: string,
  inputs: Option.Option<UnitInputs>,
): Effect.Effect<void, never, RepositoryFiles> =>
  Effect.gen(function* writeInputs() {
    const files = yield* RepositoryFiles;
    const file = yield* inputsFileOf(root, config);
    yield* Option.match(inputs, {
      onNone: () => files.removeFile(file),
      onSome: (held) =>
        Schema.encodeEffect(UnitInputsJson)(held).pipe(
          Effect.orDie,
          Effect.flatMap((text) => files.writeFile(file, text)),
        ),
    });
  });

export const recordProjectFacts = Effect.fn(function* recordProjectFacts({
  root,
  configs,
  sourceChecks,
}: RecordRequest) {
  const files = yield* RepositoryFiles;
  const workspace = yield* openConceptWorkspace(root);
  const codec = yield* projectFactsJson(root);
  const factsOf = recordedFactsAt(workspace, sourceChecks);
  const record = Effect.fn(function* record(config: string) {
    const recorded = yield* factsOf(config);
    const text = yield* Schema.encodeEffect(codec)(recorded.value).pipe(Effect.orDie);
    const factsFile = yield* factsFileOf(root, config);
    yield* files.writeFile(factsFile, text);
    yield* writtenInputs(root, config, recorded.inputs);
  });
  yield* Effect.forEach(configs, record, { concurrency: 1, discard: true });
}, Effect.scoped);

const readOutput = Effect.fn(function* readOutput(root: string, config: string) {
  const files = yield* RepositoryFiles;
  const codec = yield* projectFactsJson(root);
  const factsFile = yield* factsFileOf(root, config);
  const inputsFile = yield* inputsFileOf(root, config);
  const text = yield* files.readFile(factsFile).pipe(Effect.flatMap(Effect.fromOption));
  const inputsText = yield* files.readFile(inputsFile);
  yield* Effect.forEach([factsFile, inputsFile], files.removeFile, { concurrency: 1 });
  const result = yield* Schema.decodeEffect(codec)(text);
  const inputs = pipe(inputsText, Option.flatMap(Schema.decodeUnknownOption(UnitInputsJson)));
  return [config, { result, inputs }] as const;
});

export const readOutputs = (
  root: string,
  configs: readonly string[],
): Effect.Effect<
  ReadonlyMap<string, Computed<ProjectFacts>>,
  Cause.NoSuchElementError | Schema.SchemaError,
  RepositoryFiles
> =>
  Effect.forEach(configs, (config) => readOutput(root, config), { concurrency: 1 }).pipe(
    Effect.map((outputs) => new Map(outputs)),
  );
