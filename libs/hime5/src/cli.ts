import type { defineTool } from "@r_masseater/vpa";
import { Console, Effect, Path } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { answerOf } from "#/analysis/index.ts";
import type { Native } from "#/analysis/index.ts";

type ToolCli = NonNullable<Parameters<typeof defineTool>[0]["cli"]>;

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

/** @hime5 hime5.cli.report */
const report = Command.make("report", { directory, json: jsonFlag }, (input) =>
  printAnswer(input.directory, (native, root) => native.report(root, input.json)),
).pipe(
  Command.withDescription(
    "Report similar shapes, equal value sets across concept ids, owner literals in non-owner positions, @hime5-distinct allowances, and constants used in more than one role without failing.",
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
  command.pipe(Command.withSubcommands([...commands, tag, report]));
