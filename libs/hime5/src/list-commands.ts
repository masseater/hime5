import type { installAll, defineTool } from "@r_masseater/vpa";
import { Console, Effect, Path } from "effect";

import { similarShapes } from "#/check-concepts/index.ts";
import {
  compareConceptFiles,
  encodeCompareReportJson,
  formatCompareReport,
} from "#/compare-concepts/index.ts";
import {
  encodeConceptsReportJson,
  formatConceptsReport,
  listConcepts,
} from "#/list-concepts/index.ts";
import { withRepositoryFiles } from "#/repository-files.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 hime5.list-commands.printed */
type Printed = Effect.Effect<void, ToolError, ToolServices>;

/** @internal */
export const printSimilar = (directory: string): Printed =>
  Effect.gen(function* listSimilar() {
    const path = yield* Path.Path;
    const lines = yield* similarShapes(path.resolve(directory));
    yield* Effect.forEach(lines, (line) => Console.log(line), { concurrency: 1, discard: true });
  }).pipe(withRepositoryFiles);

/** @internal */
export const printConcepts = (directory: string, json: boolean): Printed =>
  Effect.gen(function* runConcepts() {
    const path = yield* Path.Path;
    const report = yield* listConcepts(path.resolve(directory));
    if (json) {
      const encoded = yield* encodeConceptsReportJson(report);
      yield* Console.log(encoded);
      return;
    }
    yield* Console.log(formatConceptsReport(report));
  }).pipe(withRepositoryFiles);

/** @internal */
export const printComparison = (files: readonly string[], json: boolean): Printed =>
  Effect.gen(function* runCompare() {
    const report = yield* compareConceptFiles(files);
    if (json) {
      const encoded = yield* encodeCompareReportJson(report);
      yield* Console.log(encoded);
      return;
    }
    yield* Console.log(formatCompareReport(report));
  }).pipe(withRepositoryFiles);
