import { commandOf } from "@r_masseater/vpa/run";

import { hime5 } from "./index.ts";

/**
 * @hime5 hime5.command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = commandOf(hime5());
