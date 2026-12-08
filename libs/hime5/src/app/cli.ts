import manifest from "@r_masseater/hime5/package.json" with { type: "json" };
import { runMainWith } from "@r_masseater/node-repo/node-main";
import { formatProblem } from "@r_masseater/repo-kit/problem";
import { nodeRepositoryFiles, RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Console, Effect, Path } from "effect";
import { Argument, Command } from "effect/cli";

import { checkRepository } from "#/features/check-concepts/index.ts";
import { TOOL_NAME } from "#/shared/lib/tool-name.ts";

const failWhenAny = (problems: readonly unknown[]): Effect.Effect<void, string> => {
  if (Arr.isReadonlyArrayNonEmpty(problems)) {
    return Effect.fail(`${problems.length} problem(s) found`);
  }
  return Effect.void;
};

const check = Effect.fn("check")(function* check(directory: string) {
  const path = yield* Path.Path;
  const files = yield* RepositoryFiles;
  const root = path.resolve(directory);
  const problems = yield* checkRepository(root);
  yield* Effect.forEach(
    problems,
    (problem) => Console.log(formatProblem((file) => files.relative(root, file))(problem)),
    { concurrency: 1, discard: true },
  );
  return yield* failWhenAny(problems);
});

/** @hime5 hime5.cli.command Top-level command line that takes the repository directory to check, defaulting to the current one. */
const command = Command.make(
  TOOL_NAME,
  {
    directory: Argument.String("directory").pipe(
      Argument.withDescription("Repository to check (default: .)"),
      Argument.withDefault("."),
    ),
  },
  (input) => check(input.directory),
);

/** @internal */
export const runCli = (): void => {
  command.pipe(
    Command.run({ version: manifest.version }),
    runMainWith({ serviceName: TOOL_NAME, services: nodeRepositoryFiles }),
  );
};
