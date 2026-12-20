import { defineTool } from "@r_masseater/vpa";
import { Command } from "effect/cli";

import { nonCheckCommands } from "#/commands.ts";
import { linter } from "#/linter.ts";
import manifest from "#package.json" with { type: "json" };

/** @hime5 hime5.hime5.tool */
export const hime5 = defineTool({
  key: "hime5",
  manifest,
  module: import.meta.url,
  settings: linter.settings,
  check: linter.check,
  cli: (command, commands) =>
    command.pipe(Command.withSubcommands([...commands, ...nonCheckCommands])),
});

export const { defineRule, definePlugin, nativePlugin } = linter;
