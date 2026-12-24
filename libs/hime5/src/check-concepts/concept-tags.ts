import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Effect, Scope } from "effect";

import {
  SignatureKind,
  SyntaxKind,
  getJSDocTags,
  getTextOfJSDocComment,
  isIdentifier,
  isInterfaceDeclaration,
  isSourceFile,
  isTypeAliasDeclaration,
  isVariableDeclaration,
  isVariableDeclarationList,
  isVariableStatement,
} from "#/compiler.ts";
import type {
  Checker,
  Node,
  Program,
  Signature,
  SourceFile,
  Type,
  VariableDeclaration,
  VariableDeclarationList,
} from "#/compiler.ts";
import { openWorkspace, problemAt } from "#/repo-kit/index.ts";
import type { Problem, RuleName, Workspace } from "#/repo-kit/index.ts";
import { conceptDistinctTag, conceptTag } from "#/tool-name.ts";

import { isDerivedValueConst } from "./derived-consts.ts";
import { isContractedConst, isDerivedType } from "./type-derivation.ts";
import type { ModuleType } from "./type-derivation.ts";

/** @hime5 hime5.concept-tags.annotated */
export interface Annotated {
  readonly node: Node;
  readonly conceptId: string;
  readonly description: string;
}

/** @hime5 hime5.concept-tags.distinct-annotation */
export interface DistinctAnnotation {
  readonly node: Node;
  readonly reason: string;
  readonly multiline: boolean;
}

/** @hime5 hime5.concept-tags.owner-tag */
export const OWNER_TAG = conceptTag();

/** @hime5 hime5.concept-tags.distinct-tag */
export const DISTINCT_TAG = conceptDistinctTag();

/** @hime5 hime5.concept-tags.owner-marker */
export const OWNER_MARKER = `@${OWNER_TAG}`;

export const openConceptWorkspace = (
  root: string,
): Effect.Effect<Workspace, never, RepositoryFiles | Scope.Scope> =>
  openWorkspace(root, OWNER_MARKER);

/** @hime5 hime5.concept-tags.rule */
export const CONCEPT_TAG_RULE: RuleName = "concept-tag";

/** @hime5 hime5.concept-tags.start-index */
const START_INDEX = 0;

/** @hime5 hime5.concept-tags.first-parameter */
const FIRST_PARAMETER = 0;

/** @hime5 hime5.concept-tags.single-block */
const SINGLE_BLOCK = 1;

/** @hime5 hime5.concept-tags.line-break */
const LINE_BREAK = "\n";

/** @hime5 hime5.concept-tags.tag-form */
const TAG_FORM = `/** @${OWNER_TAG} <concept-id> */`;

const isWhitespace = (character: string): boolean =>
  character === " " ||
  character === "\t" ||
  character === "\n" ||
  character === "\r" ||
  character === "\f" ||
  character === "\v";

const splitConceptText = (text: string): readonly [conceptId: string, description: string] => {
  const trimmed = Str.trim(text);
  if (Str.isEmpty(trimmed)) {
    return ["", ""];
  }
  const gap = pipe(
    Arr.makeBy(trimmed.length, (index) => index),
    Arr.findFirst((index) => Option.exists(Str.charAt(index)(trimmed), isWhitespace)),
  );
  return Option.match(gap, {
    onNone: () => [trimmed, ""] as const,
    onSome: (index) =>
      [Str.slice(START_INDEX, index)(trimmed), Str.trim(Str.slice(index)(trimmed))] as const,
  });
};

const annotationOf = (node: Node, text: string): Annotated => {
  const [conceptId, description] = splitConceptText(text);
  return { node, conceptId, description };
};

export const annotationsOf = (node: Node): readonly Annotated[] =>
  pipe(
    getJSDocTags(node),
    Arr.filter((tag) => tag.tagName.text === OWNER_TAG),
    Arr.map((tag) => annotationOf(node, getTextOfJSDocComment(tag.comment) ?? "")),
  );

export const distinctAnnotationsOf = (node: Node): readonly DistinctAnnotation[] =>
  pipe(
    getJSDocTags(node),
    Arr.filter((tag) => tag.tagName.text === DISTINCT_TAG),
    Arr.map((tag) => {
      const raw = getTextOfJSDocComment(tag.comment) ?? "";
      return {
        node,
        reason: Str.trim(raw),
        multiline: Str.includes(LINE_BREAK)(raw),
      };
    }),
  );

const isConstList = (list: VariableDeclarationList): boolean =>
  Option.fromUndefinedOr(list.getFirstToken()).pipe(
    Option.exists((token) => token.kind === SyntaxKind.ConstKeyword),
  );

const isModuleStatementList = (list: VariableDeclarationList): boolean =>
  isVariableStatement(list.parent) && isSourceFile(list.parent.parent);

const isAmbientStatement = ({ parent }: VariableDeclarationList): boolean =>
  isVariableStatement(parent) &&
  pipe(
    Arr.fromIterable(parent.modifiers ?? []),
    Arr.some((modifier) => modifier.kind === SyntaxKind.DeclareKeyword),
  );

const isModuleConstList = (node: Node): node is VariableDeclarationList =>
  isVariableDeclarationList(node) &&
  isModuleStatementList(node) &&
  isConstList(node) &&
  !isAmbientStatement(node);

export const isModuleConst = (node: Node): node is VariableDeclaration =>
  isVariableDeclaration(node) && isIdentifier(node.name) && isModuleConstList(node.parent);

export const isDeclarationModuleConst = (node: Node): node is VariableDeclaration =>
  node.getSourceFile().isDeclarationFile &&
  isVariableDeclaration(node) &&
  isIdentifier(node.name) &&
  isVariableDeclarationList(node.parent) &&
  isModuleStatementList(node.parent) &&
  isConstList(node.parent);

const isNeverType =
  (checker: Checker) =>
  (type: Type): boolean =>
    type.id === checker.getNeverType().id;

const isDummyConstructSignature =
  (checker: Checker) =>
  (signature: Signature): boolean =>
    Arr.isReadonlyArrayNonEmpty(signature.parameters) &&
    isNeverType(checker)(checker.getParameterType(signature, FIRST_PARAMETER));

const isCallable =
  (checker: Checker) =>
  (type: Type): boolean =>
    Arr.isReadonlyArrayNonEmpty(checker.getSignaturesOfType(type, SignatureKind.Call)) ||
    pipe(
      checker.getSignaturesOfType(type, SignatureKind.Construct),
      Arr.some((signature) => !isDummyConstructSignature(checker)(signature)),
    );

export const holdsValue =
  (checker: Checker) =>
  (declaration: VariableDeclaration): boolean =>
    !isCallable(checker)(checker.getTypeAtLocation(declaration.name));

const hasTypeParameters = (node: ModuleType): boolean =>
  Arr.isReadonlyArrayNonEmpty(Arr.fromIterable(node.typeParameters ?? []));

export const isModuleType = (node: Node): node is ModuleType =>
  (isInterfaceDeclaration(node) || isTypeAliasDeclaration(node)) &&
  isSourceFile(node.parent) &&
  !hasTypeParameters(node);

/** @hime5 hime5.concept-tags.concept-target-node */
export type ConceptTargetNode = VariableDeclaration | ModuleType;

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

const lacksConceptTag =
  (checker: Checker, program: Program) =>
  (node: ConceptTargetNode): boolean =>
    isEligibleTarget(checker, program)(node) && Arr.isReadonlyArrayEmpty(annotationsOf(node));

export const missingConceptTagsIn =
  (checker: Checker, program: Program) =>
  (sourceFile: SourceFile): readonly ConceptTargetNode[] =>
    pipe(moduleDeclarationsIn(sourceFile), Arr.filter(lacksConceptTag(checker, program)));

export const jsDocHostOf = (declaration: ConceptTargetNode): Node => {
  if (isVariableDeclaration(declaration)) {
    return declaration.parent.parent;
  }
  return declaration;
};

export const hasSplitJsDocBlocks = (declaration: ConceptTargetNode): boolean =>
  Arr.fromIterable(jsDocHostOf(declaration).jsDoc ?? []).length > SINGLE_BLOCK;

const tagFormatProblemOf = (
  declaration: ConceptTargetNode,
  annotations: readonly Annotated[],
): Option.Option<string> => {
  const name = declaration.name.getText();
  if (hasSplitJsDocBlocks(declaration)) {
    return Option.some(
      `The JSDoc tags of ${name} are split across multiple blocks. Put all tags in a single JSDoc block, one tag per line.`,
    );
  }
  if (
    pipe(
      annotations,
      Arr.some(({ description }) => Str.isNonEmpty(description)),
    )
  ) {
    return Option.some(
      `The concept tag of ${name} has a description. Write ${TAG_FORM} with nothing after the id, and let the id name what the value means.`,
    );
  }
  return Option.none();
};

const tagProblemOf =
  (checker: Checker, program: Program) =>
  (declaration: ConceptTargetNode, missing: string): Option.Option<string> => {
    if (lacksConceptTag(checker, program)(declaration)) {
      return Option.some(
        `${declaration.name.getText()} ${missing} Write ${TAG_FORM} on the line above it.`,
      );
    }
    return tagFormatProblemOf(declaration, annotationsOf(declaration));
  };

const derivedTagProblemOf = (
  declaration: ConceptTargetNode,
  kind: string,
): Option.Option<string> => {
  if (Arr.isReadonlyArrayEmpty(annotationsOf(declaration))) {
    return Option.none();
  }
  return Option.some(
    `${declaration.name.getText()} is derived from an existing concept or library type, so it does not define a new concept. Remove the @${OWNER_TAG} tag from the ${kind}.`,
  );
};

const constantProblemOf =
  (checker: Checker, program: Program) =>
  (declaration: VariableDeclaration): Option.Option<string> => {
    if (isEligibleTarget(checker, program)(declaration)) {
      return tagProblemOf(checker, program)(declaration, "holds a value, so it names a concept.");
    }
    if (isContractedConst(checker, program)(declaration)) {
      return tagFormatProblemOf(declaration, annotationsOf(declaration));
    }
    return derivedTagProblemOf(declaration, "constant");
  };

const typeProblemOf =
  (checker: Checker, program: Program) =>
  (declaration: ModuleType): Option.Option<string> => {
    if (isEligibleTarget(checker, program)(declaration)) {
      return tagProblemOf(checker, program)(
        declaration,
        "is a type that no value derives, so it names a concept of its own.",
      );
    }
    return derivedTagProblemOf(declaration, "type");
  };

export const tagsDerivedDeclaration =
  (checker: Checker, program: Program) =>
  (declaration: ConceptTargetNode): boolean => {
    if (isEligibleTarget(checker, program)(declaration)) {
      return false;
    }
    if (
      isVariableDeclaration(declaration) &&
      (!holdsValue(checker)(declaration) || isContractedConst(checker, program)(declaration))
    ) {
      return false;
    }
    return Arr.isReadonlyArrayNonEmpty(annotationsOf(declaration));
  };

const conceptTagProblem =
  (node: Node) =>
  (message: string): Problem =>
    problemAt({ rule: CONCEPT_TAG_RULE, message })(node);

const problemOf =
  (checker: Checker, program: Program) =>
  (declaration: ConceptTargetNode): Option.Option<string> => {
    if (isVariableDeclaration(declaration)) {
      return constantProblemOf(checker, program)(declaration);
    }
    return typeProblemOf(checker, program)(declaration);
  };

const isCheckedDeclaration =
  (checker: Checker) =>
  (declaration: ConceptTargetNode): boolean =>
    !isVariableDeclaration(declaration) || holdsValue(checker)(declaration);

export const conceptTagProblemsIn =
  (checker: Checker, program: Program) =>
  (sourceFile: SourceFile): readonly Problem[] =>
    pipe(
      moduleDeclarationsIn(sourceFile),
      Arr.filter(isCheckedDeclaration(checker)),
      Arr.map((declaration) =>
        Option.map(problemOf(checker, program)(declaration), conceptTagProblem(declaration)),
      ),
      Arr.getSomes,
    );
