import {
  isInterfaceDeclaration,
  isSatisfiesExpression,
  isTypeAliasDeclaration,
  isTypeReferenceNode,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  InterfaceDeclaration,
  Node,
  Program,
  TypeAliasDeclaration,
  TypeNode,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import {
  childrenOf,
  declarationsOf,
  declaresAType,
  isGenericDeclaration,
  referencedSymbols,
  symbolAt,
} from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, pipe } from "effect";
import {
  isIndexedAccessTypeNode,
  isMappedTypeNode,
  isParenthesizedTypeNode,
  isTypeOperatorNode,
} from "tsrs/ast/is";

/** @hime5 hime5.type-derivation.module-type */
export type ModuleType = InterfaceDeclaration | TypeAliasDeclaration;

/** @hime5 hime5.type-derivation.composite-type-kinds */
const COMPOSITE_TYPE_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.UnionType,
  SyntaxKind.IntersectionType,
  SyntaxKind.TupleType,
  SyntaxKind.TypeLiteral,
  SyntaxKind.MappedType,
  SyntaxKind.FunctionType,
  SyntaxKind.ConstructorType,
]);

const queriesAValue = (node: Node): boolean => {
  if (node.kind === SyntaxKind.TypeQuery) {
    return true;
  }
  if (COMPOSITE_TYPE_KINDS.has(node.kind)) {
    return false;
  }
  return pipe(childrenOf(node), Arr.some(queriesAValue));
};

const referencesTypeContract =
  (checker: Checker, program: Program) =>
  (node: Node): boolean =>
    pipe(
      referencedSymbols(checker)(node),
      Arr.flatMap(declarationsOf),
      Arr.some(
        (declaration) =>
          !program.isSourceFileDefaultLibrary(declaration.getSourceFile()) &&
          declaresAType([declaration]),
      ),
    );

export const isContractedConst =
  (checker: Checker, program: Program) =>
  (declaration: VariableDeclaration): boolean => {
    if (
      Option.exists(Option.fromUndefinedOr(declaration.type), (typeNode) =>
        referencesTypeContract(checker, program)(typeNode),
      )
    ) {
      return true;
    }
    return Option.fromUndefinedOr(declaration.initializer).pipe(
      Option.filter(isSatisfiesExpression),
      Option.exists((expression) => referencesTypeContract(checker, program)(expression.type)),
    );
  };

const isRecordUtility = (declaration: TypeAliasDeclaration): boolean =>
  isMappedTypeNode(declaration.type) &&
  Option.exists(Option.fromUndefinedOr(declaration.type.type), isTypeReferenceNode);

const isDerivationUtility =
  (checker: Checker, program: Program) =>
  (typeNode: TypeNode): boolean =>
    isTypeReferenceNode(typeNode) &&
    symbolAt(checker)(typeNode.typeName).pipe(
      Option.map(declarationsOf),
      Option.exists(
        Arr.some(
          (declaration) =>
            program.isSourceFileDefaultLibrary(declaration.getSourceFile()) &&
            isTypeAliasDeclaration(declaration) &&
            isGenericDeclaration(declaration) &&
            !isRecordUtility(declaration),
        ),
      ),
    );

const innerTypeOf =
  (checker: Checker, program: Program) =>
  (typeNode: TypeNode): Option.Option<TypeNode> => {
    if (isIndexedAccessTypeNode(typeNode)) {
      return Option.some(typeNode.objectType);
    }
    if (isTypeOperatorNode(typeNode) && typeNode.operator === SyntaxKind.KeyOfKeyword) {
      return Option.some(typeNode.type);
    }
    if (isDerivationUtility(checker, program)(typeNode) && isTypeReferenceNode(typeNode)) {
      return Arr.head(Arr.fromIterable(typeNode.typeArguments ?? []));
    }
    return Option.none();
  };

const isPlainContractReference =
  (checker: Checker, program: Program) =>
  (typeNode: TypeNode): boolean =>
    isTypeReferenceNode(typeNode) &&
    Arr.isReadonlyArrayEmpty(Arr.fromIterable(typeNode.typeArguments ?? [])) &&
    referencesTypeContract(checker, program)(typeNode);

const isDerivedTypeNode =
  (checker: Checker, program: Program) =>
  (typeNode: TypeNode, allowPlainReference: boolean): boolean => {
    if (queriesAValue(typeNode)) {
      return true;
    }
    if (isParenthesizedTypeNode(typeNode)) {
      return isDerivedTypeNode(checker, program)(typeNode.type, allowPlainReference);
    }
    if (allowPlainReference && isPlainContractReference(checker, program)(typeNode)) {
      return true;
    }
    return innerTypeOf(
      checker,
      program,
    )(typeNode).pipe(Option.exists((inner) => isDerivedTypeNode(checker, program)(inner, true)));
  };

export const isDerivedType =
  (checker: Checker, program: Program) =>
  (node: ModuleType): boolean => {
    if (isInterfaceDeclaration(node)) {
      return (
        Arr.isReadonlyArrayEmpty(node.members) &&
        pipe(
          Arr.fromIterable(node.heritageClauses ?? []),
          Arr.some(
            (clause) =>
              clause.token === SyntaxKind.ExtendsKeyword &&
              referencesTypeContract(checker, program)(clause),
          ),
        )
      );
    }
    return isDerivedTypeNode(checker, program)(node.type, false);
  };
