import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { toolFailed } from "@r_masseater/vpa";
import type { ToolError, ToolServices } from "@r_masseater/vpa";
import { Effect, Layer } from "effect";

import { TOOL_NAME } from "#/tool-name.ts";

/** @internal */
export const withRepositoryFiles = <Value, Failure>(
  effect: Effect.Effect<Value, Failure, ToolServices | RepositoryFiles>,
): Effect.Effect<Value, ToolError, ToolServices> =>
  Layer.build(nodeRepositoryFiles).pipe(
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
    Effect.mapError(toolFailed(TOOL_NAME)),
  );
