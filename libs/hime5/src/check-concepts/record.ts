import { Array as Arr, Effect, FileSystem, Option, Schema, pipe } from "effect";

import { decodeInputs, encodeInputs } from "#/repo-kit/index.ts";
import type { Computed } from "#/repo-kit/index.ts";

import { recordedFactsAt } from "./check.ts";
import { openConceptWorkspace } from "./concept-tags.ts";
import { locatedFacts } from "./facts.ts";
import type { ProjectFacts } from "./facts.ts";

/** @hime5 hime5.check-concepts.record.config-facts */
type ConfigFacts = readonly [config: string, computed: Computed<ProjectFacts>];

/** @hime5 hime5.record.request */
export interface RecordRequest {
  readonly root: string;
  readonly output: string;
  readonly configs: readonly string[];
}

/** @hime5 hime5.record.inputs-text */
const InputsText = Schema.OptionFromNullOr(Schema.String);

const recordsJson = Effect.fn(function* recordsJson(root: string) {
  const facts = yield* locatedFacts(root);
  const Recorded = Schema.Struct({ config: Schema.String, facts, inputs: InputsText });
  return Recorded.pipe(Schema.Array, Schema.fromJsonString);
});

/** @internal */
export const computedInProcess = Effect.fn(function* computedInProcess(
  root: string,
  configs: readonly string[],
) {
  const workspace = yield* openConceptWorkspace(root);
  const factsOf = recordedFactsAt(workspace, []);
  const computed = yield* Effect.forEach(
    configs,
    (config) =>
      factsOf(config).pipe(
        Effect.map(({ value, inputs }): ConfigFacts => [config, { result: value, inputs }]),
      ),
    { concurrency: 1 },
  );
  return new Map(computed);
}, Effect.scoped);

/** @stability experimental */
export const recordProjectFacts = Effect.fn(function* recordProjectFacts({
  root,
  output,
  configs,
}: RecordRequest) {
  const fs = yield* FileSystem.FileSystem;
  const codec = yield* recordsJson(root);
  const computed = yield* computedInProcess(root, configs);
  const records = yield* Effect.forEach(
    computed,
    ([config, { result, inputs }]) =>
      inputs.pipe(
        Option.map(encodeInputs),
        Effect.transposeOption,
        Effect.map((encoded) => ({ config, facts: result, inputs: encoded })),
      ),
    { concurrency: 1 },
  );
  const text = yield* Schema.encodeEffect(codec)(records);
  yield* fs.writeFileString(output, text);
});

/** @internal */
export const readRecords = Effect.fn(function* readRecords(root: string, output: string) {
  const fs = yield* FileSystem.FileSystem;
  const codec = yield* recordsJson(root);
  const text = yield* fs.readFileString(output);
  const records = yield* Schema.decodeEffect(codec)(text);
  return pipe(
    records,
    Arr.map(({ config, facts, inputs }): ConfigFacts => [
      config,
      { result: facts, inputs: inputs.pipe(Option.flatMap(decodeInputs)) },
    ]),
  );
});
