import type { installAll } from "@r_masseater/vpa";
import type { Effect } from "effect";

/** @internal */
export type ToolError = Effect.Error<typeof installAll>;
