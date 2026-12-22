import { defineTool } from "@r_masseater/vpa";

import { cli } from "#/commands.ts";
import { linter } from "#/linter.ts";
import manifest from "#package.json" with { type: "json" };

type Frame = typeof linter;

/** @hime5 hime5.hime5.tool */
const HIME5: ReturnType<typeof defineTool<"hime5", Frame["settings"]["Type"], unknown>> =
  defineTool({
    key: "hime5",
    manifest,
    module: import.meta.url,
    settings: linter.settings,
    check: linter.check,
    cli,
  });

/** @stability experimental */
export const hime5 = (): typeof HIME5 => HIME5;

/** @stability experimental */
export const lintRepository: Frame["check"] = linter.check;

export const defineRule: Frame["defineRule"] = linter.defineRule;

export const definePlugin: Frame["definePlugin"] = linter.definePlugin;

export const nativePlugin: Frame["nativePlugin"] = linter.nativePlugin;
