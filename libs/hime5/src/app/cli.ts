import manifest from "@r_masseater/hime5/package.json" with { type: "json" };
import { runMainWith } from "@r_masseater/node-repo/node-main";
import { formatProblem } from "@r_masseater/repo-kit/problem";
import { nodeRepositoryFiles, RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Console, Effect, Path } from "effect";
import { Argument, Command } from "effect/cli";

import { checkRepository } from "#/features/check-concepts/index.ts";
import { TOOL_NAME } from "#/shared/lib/tool-name.ts";

/** Fails with a count when the check found problems, so the command exits non-zero. */
const failWhenAny = (problems: readonly unknown[]): Effect.Effect<void, string> => {
  if (Arr.isReadonlyArrayNonEmpty(problems)) {
    return Effect.fail(`${problems.length} problem(s) found`);
  }
  return Effect.void;
};

/**
 * Checks the concept tags of a repository, prints each problem relative to its root and fails when
 * any were found.
 */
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

/**
 * Top-level command line that takes the repository directory to check, defaulting to the current
 * one.
 * @hime5 hime5.cli.command
 */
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

/**
 * Entry point of the executable that runs the command with the Node repository services and
 * tracing.
 * @internal
 */
export const runCli = (): void => {
  command.pipe(
    Command.run({ version: manifest.version }),
    runMainWith({ serviceName: TOOL_NAME, services: nodeRepositoryFiles }),
  );
};
