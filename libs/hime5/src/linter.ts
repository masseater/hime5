import { defineLinter } from "@r_masseater/vpa-lintframe";
import { Schema } from "effect";

import { lint } from "#/lint.ts";
import type { Hime5Settings, Rule } from "#/types.ts";

/** @hime5 hime5.linter.own-schema */
const OwnSchema = Schema.Struct({ glossary: Schema.optionalKey(Schema.String) });

/**
 * @hime5 hime5.linter.linter
 * @stability experimental
 */
export const linter = defineLinter<Rule, typeof OwnSchema.fields>({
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
