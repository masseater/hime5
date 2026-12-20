import manifest from "@r_masseater/hime5/package.json" with { type: "json" };
import { runMainWith } from "@r_masseater/node-repo/node-main";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { formatProblem } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Console, Effect, Path, pipe } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import {
  checkRepositoryInParallel,
  FACTS_COMMAND,
  formatTagMissing,
  recordProjectFacts,
  similarShapes,
  tagMissing,
  TOOL_NAME,
} from "#/check-concepts/index.ts";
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
import {
  encodeInspectionReportJson,
  formatInspectionReport,
  reportRepository,
} from "#/report-concepts/index.ts";

/** @hime5 hime5.cli.minimum-compare-files */
const MINIMUM_COMPARE_FILES = 2;

/** @hime5 hime5.cli.minimum-projects */
const MINIMUM_PROJECTS = 1;

const failWhenAny = (problems: readonly unknown[]): Effect.Effect<void, string> => {
  if (Arr.isReadonlyArrayNonEmpty(problems)) {
    return Effect.fail(`${problems.length} problem(s) found`);
  }
  return Effect.void;
};

const check = Effect.fn(function* check(directory: string) {
  const path = yield* Path.Path;
  const root = path.resolve(directory);
  const problems = yield* checkRepositoryInParallel(root);
  yield* Effect.forEach(
    problems,
    (problem) => Console.log(formatProblem((file) => path.relative(root, file))(problem)),
    { concurrency: 1, discard: true },
  );
  return yield* failWhenAny(problems);
});

const runProjectFacts = Effect.fn(function* runProjectFacts(
  directory: string,
  configs: readonly string[],
) {
  const path = yield* Path.Path;
  const root = path.resolve(directory);
  yield* recordProjectFacts({
    root,
    configs: pipe(
      configs,
      Arr.map((config) => path.resolve(root, config)),
    ),
    sourceChecks: [],
  });
});

const runTagMissing = Effect.fn(function* runTagMissing(directory: string) {
  const path = yield* Path.Path;
  const root = path.resolve(directory);
  const result = yield* tagMissing(root);
  yield* Console.log(formatTagMissing((file) => path.relative(root, file))(result));
});

const listSimilar = Effect.fn(function* listSimilar(directory: string) {
  const path = yield* Path.Path;
  const lines = yield* similarShapes(path.resolve(directory));
  yield* Effect.forEach(lines, (line) => Console.log(line), { concurrency: 1, discard: true });
});

const runConcepts = Effect.fn(function* runConcepts(directory: string, json: boolean) {
  const path = yield* Path.Path;
  const report = yield* listConcepts(path.resolve(directory));
  if (json) {
    const encoded = yield* encodeConceptsReportJson(report);
    yield* Console.log(encoded);
    return;
  }
  yield* Console.log(formatConceptsReport(report));
});

const runCompare = Effect.fn(function* runCompare(files: readonly string[], json: boolean) {
  const report = yield* compareConceptFiles(files);
  if (json) {
    const encoded = yield* encodeCompareReportJson(report);
    yield* Console.log(encoded);
    return;
  }
  yield* Console.log(formatCompareReport(report));
});

const runReport = Effect.fn(function* runReport(directory: string, json: boolean) {
  const path = yield* Path.Path;
  const found = yield* reportRepository(path.resolve(directory));
  if (json) {
    const encoded = yield* encodeInspectionReportJson(found);
    yield* Console.log(encoded);
    return;
  }
  yield* Console.log(formatInspectionReport(found));
});

/** @hime5 hime5.cli.directory */
const directory = Argument.String("directory").pipe(
  Argument.withDescription("Repository to read (default: .)"),
  Argument.withDefault("."),
);

/** @hime5 hime5.cli.json-flag */
const jsonFlag = Flag.Boolean("json").pipe(
  Flag.withDescription("Prints the result as JSON"),
  Flag.withDefault(false),
);

/** @hime5 hime5.cli.tag-missing-flag */
const tagMissingFlag = Flag.Boolean("tag-missing").pipe(
  Flag.withDescription(
    "Insert missing @hime5 tags using deterministic ids without modifying existing tags or resolving duplicates",
  ),
  Flag.withDefault(false),
);

/** @hime5 hime5.cli.project-root */
const projectRoot = Argument.String("directory").pipe(
  Argument.withDescription("Repository the project belongs to"),
);

/** @hime5 hime5.cli.tsconfig-argument */
const tsconfigs = Argument.String("tsconfig").pipe(
  Argument.atLeast(MINIMUM_PROJECTS),
  Argument.withDescription("The tsconfig.json of each project to read"),
);

/** @hime5 hime5.cli.compare-files */
const compareFiles = Argument.String("file").pipe(
  Argument.atLeast(MINIMUM_COMPARE_FILES),
  Argument.withDescription("Concept report JSON files produced by `hime5 concepts --json`"),
);

/** @hime5 hime5.cli.similar */
const similar = Command.make("similar", { directory }, (input) =>
  listSimilar(input.directory),
).pipe(
  Command.withDescription(
    "List pairs of types whose own properties are nearly the same, as candidates for one concept.",
  ),
);

/** @hime5 hime5.cli.concepts */
const concepts = Command.make("concepts", { directory, json: jsonFlag }, (input) =>
  runConcepts(input.directory, input.json),
).pipe(
  Command.withDescription(
    "List every concept in the repository with export paths, usage breakdown, and similarity clusters.",
  ),
);

/** @hime5 hime5.cli.compare */
const compare = Command.make("compare", { files: compareFiles, json: jsonFlag }, (input) =>
  runCompare(input.files, input.json),
).pipe(
  Command.withDescription(
    "Compare multiple `hime5 concepts --json` reports across repositories for duplicates and overlaps.",
  ),
);

/** @hime5 hime5.cli.report */
const report = Command.make("report", { directory, json: jsonFlag }, (input) =>
  runReport(input.directory, input.json),
).pipe(
  Command.withDescription(
    "Report similar shapes, equal value sets across concept ids, owner literals in non-owner positions, and @hime5-distinct allowances without failing.",
  ),
);

/** @hime5 hime5.cli.project-facts */
const projectFacts = Command.make(FACTS_COMMAND, { directory: projectRoot, tsconfigs }, (input) =>
  runProjectFacts(input.directory, input.tsconfigs),
).pipe(
  Command.withDescription(
    "Write the concept facts of some TypeScript projects under node_modules/.cache/hime5, which is how hime5 runs the projects of a repository in parallel.",
  ),
);

/** @hime5 hime5.cli.command */
const command = Command.make(
  TOOL_NAME,
  { directory, tagMissing: tagMissingFlag },
  (input): ReturnType<typeof check> | ReturnType<typeof runTagMissing> => {
    if (input.tagMissing) {
      return runTagMissing(input.directory);
    }
    return check(input.directory);
  },
).pipe(Command.withSubcommands([similar, concepts, compare, report, projectFacts]));

/** @internal */
export const runCli = (): void => {
  command.pipe(
    Command.run({ version: manifest.version }),
    runMainWith({ serviceName: TOOL_NAME, services: nodeRepositoryFiles }),
  );
};
