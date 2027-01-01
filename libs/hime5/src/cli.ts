import type { defineTool } from "@r_masseater/vpa";
import { Console, Effect, Path } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { answerOf } from "#/analysis/index.ts";

type ToolCli = NonNullable<Parameters<typeof defineTool>[0]["cli"]>;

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
  Effect.gen(function* print() {
    const path = yield* Path.Path;
    const root = path.resolve(input.directory);
    const answer = yield* answerOf((native) => native.report(root, input.json));
    yield* Console.log(answer);
  }),
).pipe(
  Command.withDescription(
    "Report similar shapes, equal value sets across concept ids, owner literals in non-owner positions, concepts that restate values another declaration holds, and constants used in more than one role without failing.",
  ),
);

/** @stability experimental */
export const cli: ToolCli = (command, commands) =>
  command.pipe(Command.withSubcommands([...commands, report]));
