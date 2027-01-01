import { Effect, Schema } from "effect";

import type { ToolError } from "#/tool-error.ts";

import { answerOf } from "./native.ts";
import { InspectionReportJson } from "./report-schema.ts";
import type { InspectionReport } from "./report-schema.ts";

/** @stability experimental */
export const reportRepository = (root: string): Effect.Effect<InspectionReport, ToolError> =>
  answerOf((native) => native.report(root, true)).pipe(
    Effect.flatMap(Schema.decodeEffect(InspectionReportJson)),
  );
