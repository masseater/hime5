import {
  getNameOfDeclaration,
  isInterfaceDeclaration,
  isPropertyDeclaration,
  isPropertySignatureDeclaration,
  isSatisfiesExpression,
  isSignatureDeclaration,
  isSourceFile,
  isTypeAliasDeclaration,
  isVariableDeclaration,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type { Node, SourceFile, TypeNode } from "@r_masseater/repo-kit/compiler";
import { descendantsOf } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, pipe } from "effect";

/** @hime5 hime5.list-positions.type-position-kinds */
const TYPE_POSITION_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.TypeReference,
  SyntaxKind.TypeQuery,
  SyntaxKind.TypeLiteral,
  SyntaxKind.UnionType,
  SyntaxKind.IntersectionType,
  SyntaxKind.IndexedAccessType,
  SyntaxKind.ConditionalType,
  SyntaxKind.MappedType,
  SyntaxKind.TupleType,
  SyntaxKind.ArrayType,
  SyntaxKind.FunctionType,
  SyntaxKind.ConstructorType,
  SyntaxKind.ParenthesizedType,
  SyntaxKind.OptionalType,
  SyntaxKind.RestType,
  SyntaxKind.TypeOperator,
  SyntaxKind.TypePredicate,
  SyntaxKind.LiteralType,
  SyntaxKind.NamedTupleMember,
  SyntaxKind.ImportType,
  SyntaxKind.InterfaceDeclaration,
  SyntaxKind.TypeAliasDeclaration,
  SyntaxKind.HeritageClause,
  SyntaxKind.ExpressionWithTypeArguments,
  SyntaxKind.TypeParameter,
  SyntaxKind.ImportDeclaration,
  SyntaxKind.ExportDeclaration,
  SyntaxKind.ImportSpecifier,
  SyntaxKind.ExportSpecifier,
  SyntaxKind.ImportClause,
  SyntaxKind.NamespaceImport,
  SyntaxKind.ImportEqualsDeclaration,
]);

const hasTypeOrImportAncestor = (node: Node): boolean => {
  if (isSourceFile(node)) {
    return false;
  }
  if (TYPE_POSITION_KINDS.has(node.kind)) {
    return true;
  }
  return hasTypeOrImportAncestor(node.parent);
};

export const isInTypeOrImportPosition = (node: Node): boolean =>
  hasTypeOrImportAncestor(node.parent);

export const isDeclarationNameNode = (node: Node): boolean => {
  const { parent } = node;
  if (
    isVariableDeclaration(parent) ||
    isInterfaceDeclaration(parent) ||
    isTypeAliasDeclaration(parent) ||
    isPropertySignatureDeclaration(parent) ||
    isPropertyDeclaration(parent) ||
    isSignatureDeclaration(parent)
  ) {
    return Option.contains(Option.fromUndefinedOr(getNameOfDeclaration(parent)), node);
  }
  return false;
};

const signatureSlotsOf = (node: Node): readonly TypeNode[] => {
  if (!isSignatureDeclaration(node)) {
    return [];
  }
  const returnSlot = Option.toArray(Option.fromUndefinedOr(node.type));
  const paramSlots = Arr.getSomes(
    pipe(
      node.parameters,
      Arr.map((parameter) => Option.fromUndefinedOr(parameter.type)),
    ),
  );
  return [...returnSlot, ...paramSlots];
};

const slotsOfNode = (node: Node): readonly TypeNode[] => {
  if (
    isVariableDeclaration(node) ||
    isPropertySignatureDeclaration(node) ||
    isPropertyDeclaration(node)
  ) {
    return Option.toArray(Option.fromUndefinedOr(node.type));
  }
  if (isSatisfiesExpression(node)) {
    return [node.type];
  }
  return signatureSlotsOf(node);
};

export const typedSlotNodesIn = (sourceFile: SourceFile): readonly TypeNode[] =>
  pipe(descendantsOf(sourceFile), Arr.flatMap(slotsOfNode));
