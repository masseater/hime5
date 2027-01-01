import { checksFailed } from "@r_masseater/vpa";
import { exposes, loadAddon } from "@r_masseater/vpa-lintframe/addon";
import { Effect } from "effect";

import type { ToolError } from "#/tool-error.ts";
import { toolName } from "#/tool-name.ts";

/** @hime5 hime5.native.native */
export interface Native {
  readonly read: (root: string) => string;
  readonly tag: (root: string) => string;
  readonly report: (root: string, json: boolean) => string;
}

const addon: Effect.Effect<Native, ToolError> = loadAddon({
  packageName: "@r_masseater/hime5",
  binary: toolName(),
  from: import.meta.url,
  isAddon: exposes<Native>(["read", "tag", "report"]),
});

const failed = (cause: unknown): ToolError =>
  checksFailed(`リポジトリを読めない: ${String(cause)}`);

/** @internal */
export const answerOf = (ask: (native: Native) => string): Effect.Effect<string, ToolError> =>
  addon.pipe(
    Effect.flatMap((native) => Effect.try({ try: () => ask(native), catch: failed })),
    Effect.withSpan("hime5.native"),
  );
