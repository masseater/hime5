import { Schema } from "effect";

import { SharedConstants } from "#/shared-constants.ts";

/** @hime5 hime5.own-settings.own-schema */
export const OwnSchema = Schema.Struct({
  sharedConstants: Schema.optionalKey(SharedConstants),
});
