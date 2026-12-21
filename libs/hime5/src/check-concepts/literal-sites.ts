import { isSourceFile, isStringLiteral } from "@r_masseater/repo-kit/compiler";
import type { Node, StringLiteral } from "@r_masseater/repo-kit/compiler";
import type { IndexedProject, Project } from "@r_masseater/repo-kit/project";
import { columnOf, descendantsOf, lineOf } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { isTestFilePath } from "#/concept-report.ts";

import { isModuleConst } from "./concept-tags.ts";
import type { RawDistinctCandidate } from "./distinct-candidates.ts";
import { isModuleSpecifier } from "./free-literals.ts";
import { ownerKeyOf } from "./owners.ts";
import { isValuePosition } from "./slots.ts";

/** @hime5 hime5.literal-sites.set-place */
export interface SetPlace {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly pos: number;
}

/** @hime5 hime5.literal-sites.literal-site */
export interface LiteralSite {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly value: string;
  readonly declarationKey: Option.Option<string>;
  readonly enclosingSets: readonly SetPlace[];
}

const enclosingKeyOf = (node: Node): Option.Option<string> => {
  if (isModuleConst(node)) {
    return ownerKeyOf(node);
  }
  if (isSourceFile(node)) {
    return Option.none();
  }
  return enclosingKeyOf(node.parent);
};

const isInsideDistinctRange =
  (ranges: readonly RawDistinctCandidate[]) =>
  (node: Node): boolean => {
    const sourceFile = node.getSourceFile();
    const start = node.getStart(sourceFile);
    const end = node.getEnd();
    return pipe(
      ranges,
      Arr.some(
        (range) => range.file === sourceFile.fileName && range.start <= start && end <= range.end,
      ),
    );
  };

const rangeKeyOf = (node: Node): string =>
  `${node.getSourceFile().fileName}#${String(node.pos)}-${String(node.end)}`;

const placeOf = (node: Node): SetPlace => ({
  file: node.getSourceFile().fileName,
  line: lineOf(node),
  column: columnOf(node),
  pos: node.pos,
});

const enclosingSetsOf = (setNodes: ReadonlyMap<string, Node>, node: Node): readonly SetPlace[] => {
  if (isSourceFile(node)) {
    return [];
  }
  const outer = enclosingSetsOf(setNodes, node.parent);
  return Option.fromUndefinedOr(setNodes.get(rangeKeyOf(node))).pipe(
    Option.match({ onNone: () => outer, onSome: (found) => [placeOf(found), ...outer] }),
  );
};

const siteOf =
  (setNodes: ReadonlyMap<string, Node>) =>
  (node: StringLiteral): LiteralSite => ({
    file: node.getSourceFile().fileName,
    line: lineOf(node),
    column: columnOf(node),
    value: node.text,
    declarationKey: enclosingKeyOf(node),
    enclosingSets: enclosingSetsOf(setNodes, node),
  });

export const literalSitesOf =
  (distinctRanges: readonly RawDistinctCandidate[], setNodes: readonly Node[]) =>
  (project: Project | IndexedProject): readonly LiteralSite[] => {
    const byRange: ReadonlyMap<string, Node> = new Map(
      pipe(
        setNodes,
        Arr.map((node) => [rangeKeyOf(node), node] as const),
      ),
    );
    return pipe(
      project.sourceFiles,
      Arr.filter((sourceFile) => !isTestFilePath(sourceFile.fileName)),
      Arr.flatMap(descendantsOf),
      Arr.filter(isStringLiteral),
      Arr.filter((node) => Str.isNonEmpty(node.text)),
      Arr.filter((node) => isValuePosition(node) && !isModuleSpecifier(node)),
      Arr.filter((node) => !isInsideDistinctRange(distinctRanges)(node)),
      Arr.map(siteOf(byRange)),
    );
  };
