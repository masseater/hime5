import { listGitFiles } from "@r_masseater/vpa";
import type { defineTool, installAll } from "@r_masseater/vpa";
import { Array as Arr, Context, Effect, pipe } from "effect";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/**
 * @hime5 hime5.asked.asked-paths
 * @internal
 */
export const AskedPaths = Context.Reference<readonly string[]>("@r_masseater/hime5/AskedPaths", {
  defaultValue: () => [],
});

/** @internal */
export const askedAmong = (
  root: string,
  targets: readonly string[],
): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  Effect.gen(function* narrowed() {
    const asked = yield* AskedPaths;
    if (Arr.isReadonlyArrayEmpty(asked)) {
      return targets;
    }
    const listed = yield* listGitFiles(root, asked);
    const files = new Set(listed);
    return pipe(
      targets,
      Arr.filter((file) => files.has(file)),
    );
  });
