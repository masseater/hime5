import { Effect, Schema } from "effect";

/** Serializes fields as JSON text, so tests can write a package manifest fixture. */
export const manifestText = (fields: unknown): Effect.Effect<string> =>
  Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(fields).pipe(Effect.orDie);
