import {
  isInterfaceDeclaration,
  isUnionTypeNode,
  isVariableDeclaration,
  isVariableStatement,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Node,
  Program,
  SourceFile,
  TypeAliasDeclaration,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import { problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { descendantsOf, referencedSymbols, symbolAt } from "@r_masseater/repo-kit/syntax";
import { finiteValuesOf } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { isTestFilePath } from "#/concept-report.ts";

import {
  annotationsOf,
  DISTINCT_TAG,
  distinctAnnotationsOf,
  hasSplitJsDocBlocks,
  holdsValue,
  isModuleConst,
  isModuleType,
  OWNER_TAG,
} from "./concept-tags.ts";
import type { DistinctAnnotation } from "./concept-tags.ts";
import { declaredConstValuesOf, symbolSourceValuesOf } from "./const-values.ts";
import { isDerivedValueConst } from "./derived-consts.ts";
import { isContractedConst, isDerivedType } from "./type-derivation.ts";
import type { ModuleType } from "./type-derivation.ts";

/** @hime5 hime5.distinct-tags.concept-target-node */
export type ConceptTargetNode = VariableDeclaration | ModuleType;

export const isDerivedConceptTarget =
  (checker: Checker, program: Program) =>
  (node: ConceptTargetNode): boolean => {
    if (isVariableDeclaration(node)) {
      return isDerivedValueConst(checker, program)(node);
    }
    return isDerivedType(checker, program)(node);
  };

/** @hime5 hime5.distinct-tags.single-distinct-tag */
const SINGLE_DISTINCT_TAG = 1;

/** @hime5 hime5.distinct-tags.distinct-marker */
export const DISTINCT_MARKER = `@${DISTINCT_TAG}`;

/** @hime5 hime5.distinct-tags.owner-marker */
export const OWNER_MARKER = `@${OWNER_TAG}`;

/** @hime5 hime5.distinct-tags.annotatable-kinds */
export const ANNOTATABLE_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.VariableDeclaration,
  SyntaxKind.FunctionDeclaration,
  SyntaxKind.ClassDeclaration,
  SyntaxKind.InterfaceDeclaration,
  SyntaxKind.TypeAliasDeclaration,
  SyntaxKind.EnumDeclaration,
  SyntaxKind.PropertySignature,
  SyntaxKind.PropertyAssignment,
  SyntaxKind.PropertyDeclaration,
]);

const annotationProblem = (message: string): ((node: Node) => Problem) =>
  problemAt({ rule: "owner-annotation", message });

export const validConceptIdOf = (declaration: ConceptTargetNode): Option.Option<string> =>
  Arr.head(annotationsOf(declaration)).pipe(
    Option.filter(
      ({ conceptId, description }) => Str.isNonEmpty(conceptId) && Str.isEmpty(description),
    ),
    Option.map(({ conceptId }) => conceptId),
  );

export const validDistinctReasonOf = (declaration: ConceptTargetNode): Option.Option<string> => {
  if (!Str.includes(DISTINCT_MARKER)(declaration.getSourceFile().text)) {
    return Option.none();
  }
  const tags = distinctAnnotationsOf(declaration);
  if (
    tags.length !== SINGLE_DISTINCT_TAG ||
    hasSplitJsDocBlocks(declaration) ||
    Option.isNone(validConceptIdOf(declaration))
  ) {
    return Option.none();
  }
  return Arr.head(tags).pipe(
    Option.filter(({ reason, multiline }) => Str.isNonEmpty(reason) && !multiline),
    Option.map(({ reason }) => reason),
  );
};

export const constOwnerValuesOf =
  (checker: Checker, program: Program) =>
  (declaration: VariableDeclaration): Option.Option<readonly Value[]> => {
    const hasMalformedDistinct =
      Arr.isReadonlyArrayNonEmpty(distinctAnnotationsOf(declaration)) &&
      Option.isNone(validDistinctReasonOf(declaration));
    if (
      isTestFilePath(declaration.getSourceFile().fileName) ||
      isContractedConst(checker, program)(declaration) ||
      isDerivedValueConst(checker, program)(declaration) ||
      hasMalformedDistinct
    ) {
      return Option.none();
    }
    return declaredConstValuesOf(checker)(declaration);
  };

const hasNoValueSources =
  (checker: Checker) =>
  (scope: Node, declaration: VariableDeclaration | TypeAliasDeclaration): boolean => {
    const selfSymbol = symbolAt(checker)(declaration.name);
    return !pipe(
      referencedSymbols(checker)(scope),
      Arr.filter((symbol) => !Option.exists(selfSymbol, (self) => self === symbol)),
      Arr.some((symbol) => Option.isSome(symbolSourceValuesOf(checker)(symbol))),
    );
  };

export const rawDeclarationValuesOf =
  (checker: Checker, program: Program) =>
  (declaration: ConceptTargetNode): Option.Option<readonly Value[]> => {
    if (isVariableDeclaration(declaration)) {
      if (
        isContractedConst(checker, program)(declaration) ||
        isDerivedValueConst(checker, program)(declaration)
      ) {
        return Option.none();
      }
      return Option.fromUndefinedOr(declaration.initializer).pipe(
        Option.filter((initializer) => hasNoValueSources(checker)(initializer, declaration)),
        Option.flatMap(() => declaredConstValuesOf(checker)(declaration)),
      );
    }
    if (
      isInterfaceDeclaration(declaration) ||
      isDerivedType(checker, program)(declaration) ||
      !isUnionTypeNode(declaration.type) ||
      !hasNoValueSources(checker)(declaration.type, declaration)
    ) {
      return Option.none();
    }
    return finiteValuesOf(checker)(checker.getTypeAtLocation(declaration.name));
  };

export const isEligibleTarget =
  (checker: Checker, program: Program) =>
  (node: Node): node is ConceptTargetNode => {
    if (isModuleConst(node)) {
      return (
        holdsValue(checker)(node) &&
        !isContractedConst(checker, program)(node) &&
        !isDerivedValueConst(checker, program)(node)
      );
    }
    return isModuleType(node) && !isDerivedType(checker, program)(node);
  };

export const moduleDeclarationsIn = (sourceFile: SourceFile): readonly ConceptTargetNode[] =>
  pipe(
    sourceFile.statements,
    Arr.fromIterable,
    Arr.flatMap((statement): readonly ConceptTargetNode[] => {
      if (isVariableStatement(statement)) {
        return pipe(
          statement.declarationList.declarations,
          Arr.fromIterable,
          Arr.filter(isModuleConst),
        );
      }
      if (isModuleType(statement)) {
        return [statement];
      }
      return [];
    }),
  );

const tagSyntaxProblem = (
  node: ConceptTargetNode,
  tags: readonly DistinctAnnotation[],
): Option.Option<Problem> => {
  if (Option.isNone(validConceptIdOf(node))) {
    return Option.some(
      annotationProblem(`@${DISTINCT_TAG} requires @${OWNER_TAG} <concept-id> in the same block.`)(
        node,
      ),
    );
  }
  if (
    tags.length > SINGLE_DISTINCT_TAG ||
    pipe(
      tags,
      Arr.some(({ multiline }) => multiline),
    )
  ) {
    return Option.some(
      annotationProblem(
        `Write a single @${DISTINCT_TAG} <reason> on one line in the same JSDoc block as @${OWNER_TAG}.`,
      )(node),
    );
  }
  if (
    pipe(
      tags,
      Arr.some(({ reason }) => Str.isEmpty(reason)),
    )
  ) {
    return Option.some(
      annotationProblem(
        `@${DISTINCT_TAG} needs a reason explaining why this value set is a distinct concept.`,
      )(node),
    );
  }
  return Option.none();
};

const targetDistinctProblem =
  (checker: Checker, program: Program) =>
  (node: ConceptTargetNode, tags: readonly DistinctAnnotation[]): Option.Option<Problem> =>
    tagSyntaxProblem(node, tags).pipe(
      Option.orElse(() => {
        if (Option.isSome(rawDeclarationValuesOf(checker, program)(node))) {
          return Option.none();
        }
        return Option.some(
          annotationProblem(
            `@${DISTINCT_TAG} is only allowed on a raw finite value set that overlaps another owner.`,
          )(node),
        );
      }),
    );

const syntaxProblemsAt =
  (checker: Checker, program: Program) =>
  (node: Node): readonly Problem[] => {
    const tags = distinctAnnotationsOf(node);
    if (Arr.isReadonlyArrayEmpty(tags)) {
      return [];
    }
    if (!isEligibleTarget(checker, program)(node)) {
      return [
        annotationProblem(
          `@${DISTINCT_TAG} is only allowed on an un-derived module-scope value const or type.`,
        )(node),
      ];
    }
    return Option.toArray(targetDistinctProblem(checker, program)(node, tags));
  };

export const distinctSyntaxProblemsIn =
  (checker: Checker, program: Program) =>
  (sourceFile: SourceFile): readonly Problem[] => {
    if (!Str.includes(DISTINCT_MARKER)(sourceFile.text)) {
      return [];
    }
    return pipe(
      descendantsOf(sourceFile),
      Arr.filter((node) => ANNOTATABLE_KINDS.has(node.kind)),
      Arr.flatMap(syntaxProblemsAt(checker, program)),
    );
  };
