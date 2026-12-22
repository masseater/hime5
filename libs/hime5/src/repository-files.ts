import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { toolFailed } from "@r_masseater/vpa";
import type { installAll, defineTool } from "@r_masseater/vpa";
import { Effect, Layer } from "effect";

import { toolName } from "#/tool-name.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

const failed = toolFailed(toolName());

/** @internal */
export const withRepositoryFiles = <Value, Failure>(
  effect: Effect.Effect<Value, Failure, ToolServices | RepositoryFiles>,
): Effect.Effect<Value, ToolError, ToolServices> =>
  Layer.build(nodeRepositoryFiles).pipe(
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
    Effect.mapError(failed),
  );
