import { defineLinter } from "@r_masseater/vpa-lintframe";
import { Effect } from "effect";

import { AskedPaths } from "#/asked.ts";
import { lint } from "#/lint.ts";
import { OwnSchema } from "#/own-settings.ts";
import { inspectedGlobs } from "#/source-files.ts";
import type { Rule } from "#/types.ts";

type Frame = ReturnType<typeof defineLinter<Rule, typeof OwnSchema.fields>>;

type Hime5Settings = Frame["settings"]["Type"];

const frame: Frame = defineLinter({
  files: inspectedGlobs(),
  scope: "repository",
  settings: OwnSchema,
  lint,
});

/**
 * @hime5 hime5.linter.linter
 * @stability experimental
 */
export const linter: Frame = {
  ...frame,
  check: (context) =>
    frame.check(context).pipe(Effect.provideService(AskedPaths, context.arguments)),
};

declare module "vite" {
  interface UserConfig {
    readonly hime5?: Hime5Settings;
  }
}
