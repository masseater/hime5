import type { Node, SourceFile } from "@r_masseater/repo-kit/compiler";
import { Array as Arr, Option, Order, String as Str, pipe } from "effect";

import { CONCEPT_TAG } from "#/tool-name.ts";

import { jsDocHostOf } from "./concept-tags.ts";
import type { ConceptTargetNode } from "./concept-tags.ts";

/** @hime5 hime5.check-concepts.tag-edits.text-edit */
export interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

/** @hime5 hime5.check-concepts.tag-edits.block-open */
const BLOCK_OPEN = "/**";

/** @hime5 hime5.check-concepts.tag-edits.block-close */
const BLOCK_CLOSE = "*/";

/** @hime5 hime5.check-concepts.tag-edits.line-break */
const LINE_BREAK = "\n";

/** @hime5 hime5.check-concepts.tag-edits.line-prefix */
const LINE_PREFIX = " * ";

/** @hime5 hime5.check-concepts.tag-edits.closing-line */
const CLOSING_LINE = ` ${BLOCK_CLOSE}`;

/** @hime5 hime5.check-concepts.tag-edits.text-start */
const TEXT_START = 0;

const lineStartOf = (text: string, position: number): number =>
  Option.match(Str.lastIndexOf(LINE_BREAK)(Str.slice(TEXT_START, position)(text)), {
    onNone: () => TEXT_START,
    onSome: (index) => index + LINE_BREAK.length,
  });

const indentAt = (text: string, position: number): string => {
  const prefix = Str.slice(lineStartOf(text, position), position)(text);
  if (Str.isEmpty(Str.trim(prefix))) {
    return prefix;
  }
  return "";
};

const tagOf = (conceptId: string): string => `@${CONCEPT_TAG} ${conceptId}`;

const insertBlock = (sourceFile: SourceFile, host: Node, conceptId: string): TextEdit => {
  const start = host.getStart(sourceFile);
  const indent = indentAt(sourceFile.text, start);
  return {
    start,
    end: start,
    replacement: `${BLOCK_OPEN} ${tagOf(conceptId)} ${BLOCK_CLOSE}${LINE_BREAK}${indent}`,
  };
};

const lineOf = (indent: string, content: string): string => `${indent}${LINE_PREFIX}${content}`;

const widenBlock = (
  text: string,
  { start, end }: { readonly start: number; readonly end: number },
  conceptId: string,
): TextEdit => {
  const indent = indentAt(text, start);
  const body = Str.trim(Str.slice(start + BLOCK_OPEN.length, end - BLOCK_CLOSE.length)(text));
  const lines = [
    BLOCK_OPEN,
    ...pipe(
      [body],
      Arr.filter(Str.isNonEmpty),
      Arr.map((content) => lineOf(indent, content)),
    ),
    lineOf(indent, tagOf(conceptId)),
    `${indent}${CLOSING_LINE}`,
  ];
  return { start, end, replacement: Arr.join(lines, LINE_BREAK) };
};

const extendBlock = (
  text: string,
  { start, end }: { readonly start: number; readonly end: number },
  conceptId: string,
): TextEdit => {
  const indent = indentAt(text, start);
  const close = end - BLOCK_CLOSE.length;
  const closingLineStart = lineStartOf(text, close);
  const tagLine = lineOf(indent, tagOf(conceptId));
  if (Str.isEmpty(Str.trim(Str.slice(closingLineStart, close)(text)))) {
    return {
      start: closingLineStart,
      end: closingLineStart,
      replacement: `${tagLine}${LINE_BREAK}`,
    };
  }
  const contentEnd =
    closingLineStart + Str.trimEnd(Str.slice(closingLineStart, close)(text)).length;
  return {
    start: contentEnd,
    end: close,
    replacement: `${LINE_BREAK}${tagLine}${LINE_BREAK}${indent} `,
  };
};

export const tagEditOf = (declaration: ConceptTargetNode, conceptId: string): TextEdit => {
  const sourceFile = declaration.getSourceFile();
  const host = jsDocHostOf(declaration);
  return Option.match(Arr.last(Arr.fromIterable(host.jsDoc ?? [])), {
    onNone: () => insertBlock(sourceFile, host, conceptId),
    onSome: (block) => {
      const range = { start: block.getStart(sourceFile), end: block.end };
      const blockText = Str.slice(range.start, range.end)(sourceFile.text);
      if (Str.includes(LINE_BREAK)(blockText)) {
        return extendBlock(sourceFile.text, range, conceptId);
      }
      return widenBlock(sourceFile.text, range, conceptId);
    },
  });
};

const latestFirst = Order.flip(Order.mapInput(Order.Number, (edit: TextEdit) => edit.start));

const applyEdit = (text: string, edit: TextEdit): string =>
  `${Str.slice(TEXT_START, edit.start)(text)}${edit.replacement}${Str.slice(edit.end)(text)}`;

export const applyEdits = (text: string, edits: readonly TextEdit[]): string => {
  let current = text;
  for (const edit of Arr.sort(edits, latestFirst)) {
    current = applyEdit(current, edit);
  }
  return current;
};
