import { defineLinter } from "@r_masseater/vpa-lintframe";

import type { Rule } from "#/types.ts";

import { lint } from "./lint.ts";
import { OwnSchema } from "./own-settings.ts";
import { inspectedGlobs } from "./source-files.ts";

type Frame = ReturnType<typeof defineLinter<Rule, typeof OwnSchema.fields>>;

/**
 * @hime5 hime5.linter.linter
 * @stability experimental
 */
export const linter: Frame = defineLinter({
  files: inspectedGlobs(),
  scope: "repository",
  settings: OwnSchema,
  lint,
});

declare module "vite" {
  interface UserConfig {
    readonly hime5?: Frame["settings"]["Type"];
  }
}
