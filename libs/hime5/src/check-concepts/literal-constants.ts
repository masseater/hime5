import {
  isExportDeclaration,
  isIdentifier,
  isVariableDeclaration,
  isVariableStatement,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type { SourceFile, VariableDeclaration } from "@r_masseater/repo-kit/compiler";
import type { Project } from "@r_masseater/repo-kit/project";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isNamedExports } from "tsrs/ast/is";

import { annotationsOf, moduleDeclarationsIn } from "./concept-tags.ts";
import { declarationLiteralEntriesOf } from "./const-values.ts";
import { constLiteralValuesOf, isDerivedConceptTarget } from "./distinct-tags.ts";
import { conceptOf, ownerKeyOf } from "./owners.ts";
import type { LiteralConstant } from "./owners.ts";

/** @hime5 hime5.literal-constants.first-tag */
const FIRST_TAG = 1;

const exportedByModifier = (declaration: VariableDeclaration): boolean => {
  const statement = declaration.parent.parent;
  return (
    isVariableStatement(statement) &&
    pipe(
      Arr.fromIterable(statement.modifiers ?? []),
      Arr.some((modifier) => modifier.kind === SyntaxKind.ExportKeyword),
    )
  );
};

const exportedNamesOf = (declaration: VariableDeclaration): readonly string[] =>
  pipe(
    Arr.fromIterable(declaration.getSourceFile().statements),
    Arr.filter(isExportDeclaration),
    Arr.flatMap((statement) =>
      Option.fromUndefinedOr(statement.exportClause).pipe(
        Option.filter(isNamedExports),
        Option.map((clause) => Arr.fromIterable(clause.elements)),
        Option.getOrElse((): readonly never[] => []),
      ),
    ),
    Arr.map((specifier) => (specifier.propertyName ?? specifier.name).text),
  );

export const isExportedConst = (declaration: VariableDeclaration): boolean =>
  exportedByModifier(declaration) ||
  (isIdentifier(declaration.name) && exportedNamesOf(declaration).includes(declaration.name.text));

const literalConstantOf =
  (project: Project) =>
  (node: VariableDeclaration, conceptId: string): readonly LiteralConstant[] =>
    pipe(
      ownerKeyOf(node),
      Option.flatMap((key) =>
        constLiteralValuesOf(
          project.checker,
          project.program,
        )(node).pipe(
          Option.map((values): LiteralConstant => ({
            ...conceptOf(project)(node, conceptId, key),
            values,
            exported: isExportedConst(node),
            entries: declarationLiteralEntriesOf(project.checker)(node),
          })),
        ),
      ),
      Option.toArray,
    );

export const literalConstantsIn =
  (project: Project) =>
  (sourceFile: SourceFile): readonly LiteralConstant[] =>
    pipe(
      moduleDeclarationsIn(sourceFile),
      Arr.filter(isVariableDeclaration),
      Arr.filter((node) => !isDerivedConceptTarget(project.checker, project.program)(node)),
      Arr.flatMap((node) =>
        pipe(
          annotationsOf(node),
          Arr.take(FIRST_TAG),
          Arr.filter(({ conceptId }) => Str.isNonEmpty(conceptId)),
          Arr.flatMap(({ conceptId }) => literalConstantOf(project)(node, conceptId)),
        ),
      ),
    );
