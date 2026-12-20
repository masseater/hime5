import { Array as Arr, pipe } from "effect";

import { TOOL_NAME } from "#/tool-name.ts";

import type { SkippedDeclaration, TagMissingResult } from "./tag-missing.ts";

const formatSkipped =
  (relative: (file: string) => string) =>
  (skipped: SkippedDeclaration): string =>
    `- ${relative(skipped.file)}:${String(skipped.line)} ${skipped.name} ${skipped.conceptId}: ${skipped.reason}`;

const fileCountOf = (result: TagMissingResult): number =>
  new Set(
    pipe(
      result.tagged,
      Arr.map((declaration) => declaration.file),
    ),
  ).size;

export const formatTagMissing =
  (relative: (file: string) => string) =>
  (result: TagMissingResult): string => {
    const skippedLines = pipe(result.skipped, Arr.map(formatSkipped(relative)));
    return Arr.join(
      [
        `Tagged ${String(result.tagged.length)} declaration(s) in ${String(fileCountOf(result))} file(s).`,
        `Skipped ${String(result.skipped.length)} declaration(s):`,
        ...skippedLines,
        "",
        "Next, finish both steps before you stop:",
        `1. Run \`vp run ${TOOL_NAME}\` and fix every finding it reports, including the skipped declarations above.`,
        `2. Run \`${TOOL_NAME} report\` and merge the similar shapes, equal value sets and owner literals in non-owner positions that it lists, or rename a concept whose id does not name what it means.`,
      ],
      "\n",
    );
  };
