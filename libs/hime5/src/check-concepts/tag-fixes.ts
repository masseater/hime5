import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import type { Problem } from "#/repo-kit/index.ts";

import { CONCEPT_TAG_RULE } from "./concept-tags.ts";
import type { TextEdit } from "./tag-edits.ts";
import { tagEditsAt } from "./tag-missing.ts";

/** @hime5 hime5.check-concepts.tag-fixes.byte-order-mark */
const BYTE_ORDER_MARK = "\uFEFF";

/** @hime5 hime5.check-concepts.tag-fixes.windows-line-break */
const WINDOWS_LINE_BREAK = "\r\n";

/** @hime5 hime5.check-concepts.tag-fixes.no-mark */
const NO_MARK = 0;

const markLengthOf = (text: string): number => {
  if (Str.startsWith(BYTE_ORDER_MARK)(text)) {
    return BYTE_ORDER_MARK.length;
  }
  return NO_MARK;
};

const withLineBreaksOf =
  (text: string) =>
  (written: string): string => {
    if (Str.includes(WINDOWS_LINE_BREAK)(text)) {
      return Str.replaceAll("\n", WINDOWS_LINE_BREAK)(written);
    }
    return written;
  };

const fixOf =
  (text: string) =>
  ({ start, end, replacement }: TextEdit): NonNullable<Problem["fix"]> => {
    const mark = markLengthOf(text);
    return { range: [start - mark, end - mark], text: withLineBreaksOf(text)(replacement) };
  };

const placeOf = ({ file, line, column }: Pick<Problem, "column" | "file" | "line">): string =>
  `${file}:${String(line)}:${String(column)}`;

const isTagProblem = ({ rule }: Problem): boolean => rule === CONCEPT_TAG_RULE;

const withFix =
  (fixes: ReadonlyMap<string, NonNullable<Problem["fix"]>>) =>
  (problem: Problem): Problem => {
    const place = placeOf(problem);
    return pipe(
      Option.fromUndefinedOr(fixes.get(place)),
      Option.filter(() => isTagProblem(problem)),
      Option.match({ onNone: () => problem, onSome: (fix) => ({ ...problem, fix }) }),
    );
  };

/** @stability experimental */
export const withTagFixes = Effect.fn(function* withTagFixes(
  root: string,
  concepts: readonly { readonly conceptId: string }[],
  problems: readonly Problem[],
) {
  if (!pipe(problems, Arr.some(isTagProblem))) {
    return problems;
  }
  const edits = yield* tagEditsAt(root, concepts);
  const fixes = new Map(
    pipe(
      edits,
      Arr.flatMap((found) =>
        pipe(
          Option.toArray(found.edit),
          Arr.map((edit) => [placeOf(found), fixOf(found.text)(edit)] as const),
        ),
      ),
    ),
  );
  return pipe(problems, Arr.map(withFix(fixes)));
});
