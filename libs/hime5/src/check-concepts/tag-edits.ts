import { lineStartAt } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Order, String as Str, pipe } from "effect";

import type { Node, SourceFile } from "#/compiler.ts";
import type { Problem } from "#/repo-kit/index.ts";
import { conceptTag } from "#/tool-name.ts";

import { annotationsOf, jsDocHostOf } from "./concept-tags.ts";
import type { ConceptTargetNode } from "./concept-tags.ts";

/** @hime5 hime5.check-concepts.tag-edits.text-edit */
interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

export type TagFix = NonNullable<Problem["fix"]>;

/** @hime5 hime5.check-concepts.tag-edits.block-open */
const BLOCK_OPEN = "/**";

/** @hime5 hime5.check-concepts.tag-edits.block-close */
const BLOCK_CLOSE = "*/";

/** @hime5 hime5.check-concepts.tag-edits.line-break */
const LINE_BREAK = "\n";

/** @hime5 hime5.check-concepts.tag-edits.windows-line-break */
const WINDOWS_LINE_BREAK = "\r\n";

/** @hime5 hime5.check-concepts.tag-edits.line-prefix */
const LINE_PREFIX = " * ";

/** @hime5 hime5.check-concepts.tag-edits.trimmed-line-prefix */
const TRIMMED_LINE_PREFIX = Str.trimStart(LINE_PREFIX);

/** @hime5 hime5.check-concepts.tag-edits.single-line */
const SINGLE_LINE = 1;

type Span = Pick<TextEdit, "end" | "start">;

/** @hime5 hime5.check-concepts.tag-edits.closing-line */
const CLOSING_LINE = ` ${BLOCK_CLOSE}`;

/** @hime5 hime5.check-concepts.tag-edits.text-start */
const TEXT_START = 0;

const indentAt = (text: string, position: number): string => {
  const prefix = Str.slice(lineStartAt(text, position), position)(text);
  if (Str.isEmpty(Str.trim(prefix))) {
    return prefix;
  }
  return "";
};

const tagOf = (conceptId: string): string => `@${conceptTag()} ${conceptId}`;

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
  const closingLineStart = lineStartAt(text, close);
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

/** @hime5 hime5.check-concepts.tag-edits.line-decoration */
const LINE_DECORATION = /[\s*]/gu;

const wholeBlock = (text: string, block: Span, hostStart: number): Option.Option<TextEdit> => {
  const between = Str.slice(block.end, hostStart)(text);
  return Option.liftPredicate({ start: block.start, end: hostStart, replacement: "" }, () =>
    Str.isEmpty(Str.trim(between)),
  );
};

const tagLineIn = (text: string, block: Span): Option.Option<TextEdit> => {
  const marker = `${TRIMMED_LINE_PREFIX}@${conceptTag()} `;
  const lines = pipe(
    Str.split(LINE_BREAK)(Str.slice(block.start, block.end)(text)),
    Arr.filter((line) => Str.startsWith(marker)(Str.trim(line))),
  );
  return pipe(
    Option.liftPredicate(lines, (found) => found.length === SINGLE_LINE),
    Option.flatMap(Arr.head),
    Option.flatMap((line) =>
      pipe(
        Str.slice(block.start, block.end)(text),
        Str.indexOf(line),
        Option.map((offset) => {
          const start = block.start + offset;
          return { start, end: start + line.length + LINE_BREAK.length, replacement: "" };
        }),
      ),
    ),
  );
};

export const tagRemovalOf = (declaration: ConceptTargetNode): Option.Option<TextEdit> => {
  const sourceFile = declaration.getSourceFile();
  const { text } = sourceFile;
  const host = jsDocHostOf(declaration);
  return pipe(
    Arr.last(Arr.fromIterable(host.jsDoc ?? [])),
    Option.filter(() =>
      Arr.every(annotationsOf(declaration), ({ description }) => Str.isEmpty(description)),
    ),
    Option.flatMap((node) => {
      const block = { start: node.getStart(sourceFile), end: node.end };
      const body = Str.slice(block.start + BLOCK_OPEN.length, block.end - BLOCK_CLOSE.length)(text);
      const ids = pipe(
        annotationsOf(declaration),
        Arr.map(({ conceptId }) => tagOf(conceptId)),
      );
      if (
        Str.replaceAll(LINE_DECORATION, "")(body) ===
        Str.replaceAll(LINE_DECORATION, "")(Arr.join(ids, ""))
      ) {
        return wholeBlock(text, block, host.getStart(sourceFile));
      }
      return tagLineIn(text, block);
    }),
  );
};

const withLineBreaksOf =
  (text: string) =>
  (written: string): string => {
    if (Str.includes(WINDOWS_LINE_BREAK)(text)) {
      return Str.replaceAll(LINE_BREAK, WINDOWS_LINE_BREAK)(written);
    }
    return written;
  };

export const fixOf =
  (text: string) =>
  ({ start, end, replacement }: TextEdit): TagFix => ({
    range: [start, end],
    text: withLineBreaksOf(text)(replacement),
  });

const latestFirst = Order.flip(Order.mapInput(Order.Number, ({ range: [start] }: TagFix) => start));

const applyFix = (text: string, { range: [start, end], text: written }: TagFix): string =>
  `${Str.slice(TEXT_START, start)(text)}${written}${Str.slice(end)(text)}`;

export const applyFixes = (text: string, fixes: readonly TagFix[]): string =>
  Arr.reduce(Arr.sort(fixes, latestFirst), text, applyFix);
