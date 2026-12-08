import { Array as Arr, Option, String as Str, pipe } from "effect";

import {
  isClassDeclaration,
  isEnumDeclaration,
  isExportAssignment,
  isExportDeclaration,
  isIdentifier,
  isImportDeclaration,
  isInterfaceDeclaration,
  isLiteralTypeNode,
  isPropertyAccessExpression,
  isPropertyDeclaration,
  isPropertySignatureDeclaration,
  isStringLiteral,
  isTypeAliasDeclaration,
  isTypeLiteralNode,
  SyntaxKind,
} from "./compiler.ts";
import type {
  Checker,
  Declaration,
  EnumDeclaration,
  Expression,
  InterfaceDeclaration,
  Node,
  Program,
  SourceFile,
  StringLiteral,
  TypeSymbol,
  Type,
  TypeAliasDeclaration,
} from "./compiler.ts";
import { NODE_MODULES } from "./repository-files.ts";

/** @hime5 repo-kit.syntax.node-modules-segment Path segment that marks a file inside an installed package. */
const NODE_MODULES_SEGMENT = `/${NODE_MODULES}/`;

/** @hime5 repo-kit.syntax.position-base Number that the first line and column count from in a reported position. */
export const POSITION_BASE = 1;

export const uniqueByReference = <Item>(items: readonly Item[]): readonly Item[] =>
  Arr.dedupeWith(items, (left, right) => left === right);

export const childrenOf = (node: Node): readonly Node[] => {
  const children: Node[] = [];
  node.forEachChild((child) => {
    children.push(child);
  });
  return children;
};

/** @hime5 repo-kit.syntax.scope-prefix First character of a scoped package name. */
const SCOPE_PREFIX = "@";

/** @hime5 repo-kit.syntax.scoped-segments Path segments a scoped package name takes. */
const SCOPED_SEGMENTS = 2;

/** @hime5 repo-kit.syntax.unscoped-segments Path segments an unscoped package name takes. */
const UNSCOPED_SEGMENTS = 1;

export const packageOf = (fileName: string): string => {
  const afterModules = pipe(
    fileName,
    Str.lastIndexOf(NODE_MODULES_SEGMENT),
    Option.match({
      onNone: () => fileName,
      onSome: (index) => Str.slice(index + NODE_MODULES_SEGMENT.length)(fileName),
    }),
  );
  const segments = Str.split("/")(afterModules);
  if (Str.startsWith(SCOPE_PREFIX)(afterModules)) {
    return pipe(Arr.take(segments, SCOPED_SEGMENTS), Arr.join("/"));
  }
  return pipe(Arr.take(segments, UNSCOPED_SEGMENTS), Arr.join("/"));
};

export const descendantsOf = (node: Node): readonly Node[] =>
  pipe(
    childrenOf(node),
    Arr.flatMap((child) => Arr.prepend(descendantsOf(child), child)),
  );

const isExternalFile =
  (program: Program) =>
  (sourceFile: SourceFile): boolean =>
    !program.isSourceFileDefaultLibrary(sourceFile) &&
    (Str.includes(NODE_MODULES_SEGMENT)(sourceFile.fileName) ||
      program.isSourceFileFromExternalLibrary(sourceFile));

export const isExternalDeclaration =
  (program: Program) =>
  (declaration: Node): boolean =>
    isExternalFile(program)(declaration.getSourceFile());

export const isOutsideDeclaration =
  (program: Program) =>
  (declaration: Node): boolean =>
    program.isSourceFileDefaultLibrary(declaration.getSourceFile()) ||
    isExternalDeclaration(program)(declaration);

/** @hime5 repo-kit.syntax.alias-kinds Syntax kinds that only give another name to something declared elsewhere. */
const ALIAS_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.ImportSpecifier,
  SyntaxKind.ImportClause,
  SyntaxKind.NamespaceImport,
  SyntaxKind.ExportSpecifier,
  SyntaxKind.ImportEqualsDeclaration,
  SyntaxKind.ExportAssignment,
]);

export const declarationsOf = (symbol: TypeSymbol): readonly Declaration[] =>
  pipe(
    symbol.declarations,
    Arr.flatMap((handle) => Option.toArray(Option.fromUndefinedOr(handle.resolve()))),
  );

const isEntityName = (expression: Expression): boolean =>
  isIdentifier(expression) ||
  (isPropertyAccessExpression(expression) && isEntityName(expression.expression));

const aliasesAnEntity = (declaration: Node): boolean =>
  !isExportAssignment(declaration) || isEntityName(declaration.expression);

const isAliasDeclaration = (declaration: Node): boolean =>
  ALIAS_KINDS.has(declaration.kind) && aliasesAnEntity(declaration);

export const resolvedSymbol =
  (checker: Checker) =>
  (symbol: TypeSymbol): TypeSymbol => {
    if (
      !pipe(
        declarationsOf(symbol),
        Arr.some((declaration) => isAliasDeclaration(declaration)),
      )
    ) {
      return symbol;
    }
    return checker.getAliasedSymbol(symbol);
  };

export const symbolAtLocation =
  (checker: Checker) =>
  (node: Node): Option.Option<TypeSymbol> =>
    Option.fromUndefinedOr(checker.getSymbolAtLocation(node));

export const symbolAt =
  (checker: Checker) =>
  (node: Node): Option.Option<TypeSymbol> =>
    symbolAtLocation(checker)(node).pipe(Option.map(resolvedSymbol(checker)));

export const referencedSymbols =
  (checker: Checker) =>
  (node: Node): readonly TypeSymbol[] => {
    const identifiers = pipe(
      Arr.prepend(descendantsOf(node), node),
      Arr.filter((candidate) => isIdentifier(candidate)),
    );
    const symbols = pipe(
      checker.getSymbolAtLocation(identifiers),
      Arr.flatMap((symbol) => Option.toArray(Option.fromUndefinedOr(symbol))),
      Arr.map(resolvedSymbol(checker)),
    );
    return uniqueByReference(symbols);
  };

export const lineOf = (node: Node): number => {
  const sourceFile = node.getSourceFile();
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + POSITION_BASE;
};

export const columnOf = (node: Node): number => {
  const sourceFile = node.getSourceFile();
  return (
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).character + POSITION_BASE
  );
};

export const contains =
  (outer: Node) =>
  (inner: Node): boolean =>
    outer.getSourceFile().fileName === inner.getSourceFile().fileName &&
    outer.getStart() <= inner.getStart() &&
    inner.getEnd() <= outer.getEnd();

export const isInsideAny =
  (outers: readonly Node[]) =>
  (node: Node): boolean =>
    pipe(
      outers,
      Arr.some((outer) => contains(outer)(node)),
    );

export const isTypeDeclaration = (
  declaration: Node,
): declaration is TypeAliasDeclaration | InterfaceDeclaration | EnumDeclaration =>
  isTypeAliasDeclaration(declaration) ||
  isInterfaceDeclaration(declaration) ||
  isEnumDeclaration(declaration);

const membersOf = (declaration: Node): readonly Node[] => {
  if (isInterfaceDeclaration(declaration) || isClassDeclaration(declaration)) {
    return declaration.members;
  }
  if (isTypeAliasDeclaration(declaration) && isTypeLiteralNode(declaration.type)) {
    return declaration.type.members;
  }
  return [];
};

const isTagNamed =
  (name: string) =>
  (member: Node): boolean =>
    (isPropertySignatureDeclaration(member) || isPropertyDeclaration(member)) &&
    pipe(
      Option.fromUndefinedOr(member.type),
      Option.exists(
        (type) =>
          isLiteralTypeNode(type) && isStringLiteral(type.literal) && type.literal.text === name,
      ),
    );

export const declaresAType = (declarations: readonly Node[]): boolean =>
  pipe(
    declarations,
    Arr.some((declaration) => isTypeDeclaration(declaration) || isClassDeclaration(declaration)),
  );

export const carriesTag =
  (name: string) =>
  (declarations: readonly Node[]): boolean =>
    pipe(declarations, Arr.flatMap(membersOf), Arr.some(isTagNamed(name)));

export const isGenericDeclaration = (declaration: Node): boolean =>
  (isTypeAliasDeclaration(declaration) || isInterfaceDeclaration(declaration)) &&
  Arr.isReadonlyArrayNonEmpty(declaration.typeParameters ?? []);

export const propertyNamesOf =
  (checker: Checker) =>
  (type: Type): readonly string[] =>
    pipe(
      checker.getPropertiesOfType(type),
      Arr.map((property) => property.name),
    );

export const moduleSpecifierLiteralOf = (statement: Node): Option.Option<StringLiteral> => {
  if (!isImportDeclaration(statement) && !isExportDeclaration(statement)) {
    return Option.none();
  }
  return Option.fromUndefinedOr(statement.moduleSpecifier).pipe(Option.filter(isStringLiteral));
};

export const moduleSpecifierOf = (statement: Node): Option.Option<string> =>
  Option.map(moduleSpecifierLiteralOf(statement), (specifier) => specifier.text);

export const importedModulesOf = (sourceFile: SourceFile): readonly string[] =>
  pipe(
    sourceFile.statements,
    Arr.map((statement) => moduleSpecifierOf(statement)),
    Arr.getSomes,
  );
