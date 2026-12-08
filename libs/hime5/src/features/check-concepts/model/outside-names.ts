import {
  SymbolFlags,
  isArrayLiteralExpression,
  isStringLiteral,
} from "@r_masseater/repo-kit/compiler";
import type { ArrayLiteralExpression, SourceFile } from "@r_masseater/repo-kit/compiler";
import type { Problem } from "@r_masseater/repo-kit/problem";
import type { Project } from "@r_masseater/repo-kit/project";
import {
  columnOf,
  carriesTag,
  declarationsOf,
  declaresAType,
  descendantsOf,
  isOutsideDeclaration,
  lineOf,
} from "@r_masseater/repo-kit/syntax";
import { formatValues } from "@r_masseater/repo-kit/values";
import { Array as Arr, HashSet, Option, pipe } from "effect";

import { MINIMUM_NAMES, TEST_FILE, listedProblem } from "./name-lists.ts";

/**
 * Shape of a bare JavaScript identifier, so list entries such as paths or phrases are never taken
 * for type names.
 * @hime5 hime5.outside-names.identifier
 */
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/u;

/**
 * Divisor that makes a list count as naming outside types only when at least half of its entries
 * are such types.
 * @hime5 hime5.outside-names.half
 */
const HALF = 2;

/**
 * Builds a cached test for whether a name is a type declared by a dependency or the language rather
 * than by the project, excluding names that are themselves library values.
 */
const outsideTypeIn = (project: Project): ((name: string) => boolean) => {
  const exported = HashSet.fromIterable(project.library.typeNames);
  const values = HashSet.fromIterable([
    ...project.library.tagNames,
    ...pipe(
      project.library.vocabularies,
      Arr.flatMap(({ vocabulary }) => vocabulary.values),
    ),
  ]);
  const known = new Map<string, boolean>();
  const isOutside = isOutsideDeclaration(project.program);
  const isGlobalType = (name: string): boolean =>
    pipe(
      Option.fromNullishOr(project.checker.resolveName(name, SymbolFlags.Type)),
      Option.map(declarationsOf),
      Option.exists(
        (declarations) =>
          declaresAType(declarations) &&
          !carriesTag(name)(declarations) &&
          pipe(declarations, Arr.every(isOutside)),
      ),
    );
  return (name) =>
    known.getOrInsertComputed(
      name,
      () =>
        IDENTIFIER.test(name) &&
        !HashSet.has(values, name) &&
        (HashSet.has(exported, name) || isGlobalType(name)),
    );
};

/**
 * Collects the string literal entries of an array literal, skipping any element that is not a plain
 * string.
 */
const namesIn = (list: ArrayLiteralExpression): readonly string[] =>
  pipe(
    list.elements,
    Arr.filter(isStringLiteral),
    Arr.map((element) => element.text),
  );

/**
 * Reports an array literal whose entries are mostly type names declared outside the project, since
 * code could decide by where a type is declared instead of keeping a hand-written list.
 */
const problemIn =
  (isOutsideType: (name: string) => boolean) =>
  (list: ArrayLiteralExpression): Option.Option<Problem> => {
    const names = namesIn(list);
    const outside = pipe(names, Arr.filter(isOutsideType));
    if (outside.length < Math.max(MINIMUM_NAMES, names.length / HALF)) {
      return Option.none();
    }
    return Option.some(
      listedProblem({
        file: list.getSourceFile().fileName,
        line: lineOf(list),
        column: columnOf(list),
        names,
        reason: `${formatValues(outside)} are types that the language or a package declares. Let the code that reads this list decide by where each type is declared, so that a new type does not mean a new entry.`,
      }),
    );
  };

/**
 * Source check that finds hand-written lists of outside type names in every array literal of a
 * non-test file.
 */
export const outsideNameProblemsIn = (
  project: Project,
): ((sourceFile: SourceFile) => readonly Problem[]) => {
  const problemOfList = problemIn(outsideTypeIn(project));
  return (sourceFile) => {
    if (TEST_FILE.test(sourceFile.fileName)) {
      return [];
    }
    return pipe(
      descendantsOf(sourceFile),
      Arr.filter(isArrayLiteralExpression),
      Arr.map(problemOfList),
      Arr.getSomes,
    );
  };
};
