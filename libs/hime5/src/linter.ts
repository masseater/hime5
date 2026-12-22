import { defineLinter } from "@r_masseater/vpa-lintframe";

import { lint } from "#/lint.ts";
import { OwnSchema } from "#/own-settings.ts";
import type { Rule } from "#/types.ts";

type Hime5Settings = ReturnType<
  typeof defineLinter<Rule, typeof OwnSchema.fields>
>["settings"]["Type"];

/**
 * @hime5 hime5.linter.linter
 * @stability experimental
 */
export const linter: ReturnType<typeof defineLinter<Rule, typeof OwnSchema.fields>> = defineLinter({
  files: ["**/tsconfig.json", "**/*.ts", "**/*.tsx"],
  scope: "repository",
  settings: OwnSchema,
  lint,
});

declare module "vite" {
  interface UserConfig {
    readonly hime5?: Hime5Settings;
  }
}
