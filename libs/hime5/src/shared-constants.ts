import { Schema } from "effect";

/** @hime5 hime5.shared-constants.texts-by-name */
const TextsByName = Schema.Record(Schema.String, Schema.String);

/** @hime5 hime5.shared-constants.constants-by-package */
export const SharedConstants = Schema.Record(Schema.String, TextsByName);
