import type { installAll } from "@r_masseater/vpa";
import { Effect, Schema } from "effect";

import { answerOf } from "#/native.ts";
import { InspectionReportJson } from "#/report-schema.ts";
import type { InspectionReport } from "#/report-schema.ts";

type ToolError = Effect.Error<typeof installAll>;

/** @stability experimental */
export const reportRepository = (root: string): Effect.Effect<InspectionReport, ToolError> =>
  answerOf((native) => native.report(root, true)).pipe(
    Effect.flatMap(Schema.decodeEffect(InspectionReportJson)),
  );
