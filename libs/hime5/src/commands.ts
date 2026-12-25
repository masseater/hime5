import type { defineTool } from "@r_masseater/vpa";
import { Console, Effect, Path } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { answerOf } from "#/native.ts";
import type { Native } from "#/native.ts";

type ToolCli = NonNullable<Parameters<typeof defineTool>[0]["cli"]>;

/** @hime5 hime5.cli.minimum-compare-files */
const MINIMUM_COMPARE_FILES = 2;

/** @hime5 hime5.cli.list-commands */
const listCommands = Effect.promise(() => import("#/list-commands.ts"));

const printAnswer = Effect.fn(function* printAnswer(
  directory: string,
  ask: (native: Native, root: string) => string,
) {
  const path = yield* Path.Path;
  const answer = yield* answerOf((native) => ask(native, path.resolve(directory)));
  yield* Console.log(answer);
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

/** @hime5 hime5.cli.compare-files */
const compareFiles = Argument.String("file").pipe(
  Argument.atLeast(MINIMUM_COMPARE_FILES),
  Argument.withDescription("Concept report JSON files produced by `hime5 concepts --json`"),
);

/** @hime5 hime5.cli.similar */
const similar = Command.make("similar", { directory }, (input) =>
  listCommands.pipe(Effect.flatMap(({ printSimilar }) => printSimilar(input.directory))),
).pipe(
  Command.withDescription(
    "List pairs of types whose own properties are nearly the same, as candidates for one concept.",
  ),
);

/** @hime5 hime5.cli.concepts */
const concepts = Command.make("concepts", { directory, json: jsonFlag }, (input) =>
  listCommands.pipe(
    Effect.flatMap(({ printConcepts }) => printConcepts(input.directory, input.json)),
  ),
).pipe(
  Command.withDescription(
    "List every concept in the repository with export paths, usage breakdown, and similarity clusters.",
  ),
);

/** @hime5 hime5.cli.compare */
const compare = Command.make("compare", { files: compareFiles, json: jsonFlag }, (input) =>
  listCommands.pipe(
    Effect.flatMap(({ printComparison }) => printComparison(input.files, input.json)),
  ),
).pipe(
  Command.withDescription(
    "Compare multiple `hime5 concepts --json` reports across repositories for duplicates and overlaps.",
  ),
);

/** @hime5 hime5.cli.report */
const report = Command.make("report", { directory, json: jsonFlag }, (input) =>
  printAnswer(input.directory, (native, root) => native.report(root, input.json)),
).pipe(
  Command.withDescription(
    "Report similar shapes, equal value sets across concept ids, owner literals in non-owner positions, and @hime5-distinct allowances without failing.",
  ),
);

/** @hime5 hime5.cli.tag */
const tag = Command.make("tag", { directory }, (input) =>
  printAnswer(input.directory, (native, root) => native.tag(root)),
).pipe(
  Command.withDescription(
    "Insert the missing @hime5 tags with generated ids, skipping every declaration that needs a decision.",
  ),
);

/**
 * @hime5 hime5.cli.cli
 * @stability experimental
 */
export const cli: ToolCli = (command, commands) =>
  command.pipe(Command.withSubcommands([...commands, tag, similar, concepts, compare, report]));
