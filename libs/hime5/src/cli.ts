import manifest from "@r_masseater/hime5/package.json" with { type: "json" };
import { runMainWith } from "@r_masseater/node-repo/node-main";
import { formatProblem } from "@r_masseater/repo-kit/problem";
import { nodeRepositoryFiles, RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Console, Effect, Path } from "effect";
import { Argument, Command } from "effect/cli";

import { checkRepository, similarShapes } from "#/check-concepts/index.ts";
import { TOOL_NAME } from "#/tool-name.ts";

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

const listSimilar = Effect.fn("listSimilar")(function* listSimilar(directory: string) {
  const path = yield* Path.Path;
  const lines = yield* similarShapes(path.resolve(directory));
  yield* Effect.forEach(lines, (line) => Console.log(line), { concurrency: 1, discard: true });
});

/** @hime5 hime5.cli.directory */
const directory = Argument.String("directory").pipe(
  Argument.withDescription("Repository to read (default: .)"),
  Argument.withDefault("."),
);

/** @hime5 hime5.cli.similar */
const similar = Command.make("similar", { directory }, (input) =>
  listSimilar(input.directory),
).pipe(
  Command.withDescription(
    "List pairs of types whose own properties are nearly the same, as candidates for one concept.",
  ),
);

/** @hime5 hime5.cli.command */
const command = Command.make(TOOL_NAME, { directory }, (input) => check(input.directory)).pipe(
  Command.withSubcommands([similar]),
);

/** @internal */
export const runCli = (): void => {
  command.pipe(
    Command.run({ version: manifest.version }),
    runMainWith({ serviceName: TOOL_NAME, services: nodeRepositoryFiles }),
  );
};
