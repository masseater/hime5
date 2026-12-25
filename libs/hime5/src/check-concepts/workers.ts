import { execPath } from "node:process";

import { JSON_EXTENSION } from "@r_masseater/glossary";
import { packageJsonAbove } from "@r_masseater/kestrion/node";
import { run } from "@r_masseater/node-repo/process";
import { cacheDirectoryOf, RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, FileSystem, Schema } from "effect";

import { toolName } from "#/tool-name.ts";

import { partitionedBy, weightsOf } from "./parallel.ts";
import { readRecords } from "./record.ts";

/** @hime5 hime5.workers.facts-command */
export const FACTS_COMMAND = "project-facts";

/** @hime5 hime5.workers.run-prefix */
const RUN_PREFIX = "run-";

/** @hime5 hime5.workers.manifest */
const Manifest = Schema.Struct({ bin: Schema.Struct({ [toolName()]: Schema.String }) });

const decodeManifest = Schema.decodeEffect(Schema.fromJsonString(Manifest));

/** @hime5 hime5.workers.worker-run */
export interface WorkerRun {
  readonly root: string;
  readonly configs: readonly string[];
  readonly workers: number;
}

const ownBin = Effect.fn(function* ownBin() {
  const files = yield* RepositoryFiles;
  const file = yield* Effect.fromOption(packageJsonAbove(import.meta.dirname));
  const text = yield* files.readFile(file).pipe(Effect.flatMap(Effect.fromOption));
  const { bin } = yield* decodeManifest(text);
  return files.resolve(files.dirname(file), bin[toolName()]);
});

const runDirectory = Effect.fn(function* runDirectory(root: string) {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* RepositoryFiles;
  const directory = files.join(root, ...cacheDirectoryOf(toolName()));
  yield* fs.makeDirectory(directory, { recursive: true });
  return yield* fs.makeTempDirectoryScoped({ directory, prefix: RUN_PREFIX });
});

/** @internal */
export const computedInWorkers = Effect.fn(function* computedInWorkers({
  root,
  configs,
  workers,
}: WorkerRun) {
  const files = yield* RepositoryFiles;
  const bin = yield* ownBin();
  const weighted = yield* weightsOf(root, configs);
  const directory = yield* runDirectory(root);
  const computed = yield* Effect.forEach(
    partitionedBy(weighted, workers),
    (assigned, index) => {
      const output = files.join(directory, `${String(index)}${JSON_EXTENSION}`);
      return run(execPath, [bin, FACTS_COMMAND, root, output, ...assigned], { show: true }).pipe(
        Effect.andThen(readRecords(root, output)),
      );
    },
    { concurrency: "unbounded" },
  );
  return new Map(Arr.flatten(computed));
}, Effect.scoped);
