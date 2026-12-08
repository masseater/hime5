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

/**
 * Path segment that marks a file inside an installed package.
 * @hime5 repo-kit.syntax.node-modules-segment
 */
const NODE_MODULES_SEGMENT = `/${NODE_MODULES}/`;

/**
 * Number that the first line and column count from in a reported position.
 * @hime5 repo-kit.syntax.position-base
 */
export const POSITION_BASE = 1;

/** Drops repeated items that are the same object. */
export const uniqueByReference = <Item>(items: readonly Item[]): readonly Item[] =>
  Arr.dedupeWith(items, (left, right) => left === right);

/** Lists the direct children of a syntax node. */
export const childrenOf = (node: Node): readonly Node[] => {
  const children: Node[] = [];
  node.forEachChild((child) => {
    children.push(child);
  });
  return children;
};

/**
 * First character of a scoped package name.
 * @hime5 repo-kit.syntax.scope-prefix
 */
const SCOPE_PREFIX = "@";

/**
 * Path segments a scoped package name takes.
 * @hime5 repo-kit.syntax.scoped-segments
 */
const SCOPED_SEGMENTS = 2;

/**
 * Path segments an unscoped package name takes.
 * @hime5 repo-kit.syntax.unscoped-segments
 */
const UNSCOPED_SEGMENTS = 1;

/** Reads the package name from the path of an installed file. */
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

/** Lists every node below a syntax node, depth first. */
export const descendantsOf = (node: Node): readonly Node[] =>
  pipe(
    childrenOf(node),
    Arr.flatMap((child) => Arr.prepend(descendantsOf(child), child)),
  );

/** Tells whether a file comes from an installed package rather than the project. */
const isExternalFile =
  (program: Program) =>
  (sourceFile: SourceFile): boolean =>
    !program.isSourceFileDefaultLibrary(sourceFile) &&
    (Str.includes(NODE_MODULES_SEGMENT)(sourceFile.fileName) ||
      program.isSourceFileFromExternalLibrary(sourceFile));

/** Tells whether a declaration sits in an installed package. */
export const isExternalDeclaration =
  (program: Program) =>
  (declaration: Node): boolean =>
    isExternalFile(program)(declaration.getSourceFile());

/** Tells whether a declaration comes from the standard library or an installed package. */
export const isOutsideDeclaration =
  (program: Program) =>
  (declaration: Node): boolean =>
    program.isSourceFileDefaultLibrary(declaration.getSourceFile()) ||
    isExternalDeclaration(program)(declaration);

/**
 * Syntax kinds that only give another name to something declared elsewhere.
 * @hime5 repo-kit.syntax.alias-kinds
 */
const ALIAS_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.ImportSpecifier,
  SyntaxKind.ImportClause,
  SyntaxKind.NamespaceImport,
  SyntaxKind.ExportSpecifier,
  SyntaxKind.ImportEqualsDeclaration,
  SyntaxKind.ExportAssignment,
]);

/** Resolves the declarations of a symbol. */
export const declarationsOf = (symbol: TypeSymbol): readonly Declaration[] =>
  pipe(
    symbol.declarations,
    Arr.flatMap((handle) => Option.toArray(Option.fromUndefinedOr(handle.resolve()))),
  );

/** Tells whether an expression is a name or a chain of property names. */
const isEntityName = (expression: Expression): boolean =>
  isIdentifier(expression) ||
  (isPropertyAccessExpression(expression) && isEntityName(expression.expression));

/** Tells whether a declaration refers to a named entity rather than an expression. */
const aliasesAnEntity = (declaration: Node): boolean =>
  !isExportAssignment(declaration) || isEntityName(declaration.expression);

/** Tells whether a declaration only aliases another symbol. */
const isAliasDeclaration = (declaration: Node): boolean =>
  ALIAS_KINDS.has(declaration.kind) && aliasesAnEntity(declaration);

/** Follows an alias to the symbol it names. */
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

/** Reads the symbol a node names, without following aliases. */
export const symbolAtLocation =
  (checker: Checker) =>
  (node: Node): Option.Option<TypeSymbol> =>
    Option.fromUndefinedOr(checker.getSymbolAtLocation(node));

/** Reads the symbol a node names, following aliases to the original. */
export const symbolAt =
  (checker: Checker) =>
  (node: Node): Option.Option<TypeSymbol> =>
    symbolAtLocation(checker)(node).pipe(Option.map(resolvedSymbol(checker)));

/** Lists the symbols that the identifiers inside a node refer to. */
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

/** Reads the line where a node starts, counted from one. */
export const lineOf = (node: Node): number => {
  const sourceFile = node.getSourceFile();
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + POSITION_BASE;
};

/** Reads the column where a node starts, counted from one. */
export const columnOf = (node: Node): number => {
  const sourceFile = node.getSourceFile();
  return (
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).character + POSITION_BASE
  );
};

/** Tells whether one node lies inside another of the same file. */
export const contains =
  (outer: Node) =>
  (inner: Node): boolean =>
    outer.getSourceFile().fileName === inner.getSourceFile().fileName &&
    outer.getStart() <= inner.getStart() &&
    inner.getEnd() <= outer.getEnd();

/** Tells whether a node lies inside any of the given nodes. */
export const isInsideAny =
  (outers: readonly Node[]) =>
  (node: Node): boolean =>
    pipe(
      outers,
      Arr.some((outer) => contains(outer)(node)),
    );

/** Tells whether a node declares a type alias, an interface or an enum. */
export const isTypeDeclaration = (
  declaration: Node,
): declaration is TypeAliasDeclaration | InterfaceDeclaration | EnumDeclaration =>
  isTypeAliasDeclaration(declaration) ||
  isInterfaceDeclaration(declaration) ||
  isEnumDeclaration(declaration);

/** Lists the members of an interface, a class or an object type alias. */
const membersOf = (declaration: Node): readonly Node[] => {
  if (isInterfaceDeclaration(declaration) || isClassDeclaration(declaration)) {
    return declaration.members;
  }
  if (isTypeAliasDeclaration(declaration) && isTypeLiteralNode(declaration.type)) {
    return declaration.type.members;
  }
  return [];
};

/** Tells whether a member is a property whose type is the given string literal. */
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

/** Tells whether any of the declarations declares a type or a class. */
export const declaresAType = (declarations: readonly Node[]): boolean =>
  pipe(
    declarations,
    Arr.some((declaration) => isTypeDeclaration(declaration) || isClassDeclaration(declaration)),
  );

/**
 * Tells whether the declarations have a property typed as the given string literal, the way a
 * tagged type marks itself.
 */
export const carriesTag =
  (name: string) =>
  (declarations: readonly Node[]): boolean =>
    pipe(declarations, Arr.flatMap(membersOf), Arr.some(isTagNamed(name)));

/** Tells whether a type alias or interface takes type parameters. */
export const isGenericDeclaration = (declaration: Node): boolean =>
  (isTypeAliasDeclaration(declaration) || isInterfaceDeclaration(declaration)) &&
  Arr.isReadonlyArrayNonEmpty(declaration.typeParameters ?? []);

/** Lists the property names of a type. */
export const propertyNamesOf =
  (checker: Checker) =>
  (type: Type): readonly string[] =>
    pipe(
      checker.getPropertiesOfType(type),
      Arr.map((property) => property.name),
    );

/** Reads the module specifier literal of an import or export declaration. */
export const moduleSpecifierLiteralOf = (statement: Node): Option.Option<StringLiteral> => {
  if (!isImportDeclaration(statement) && !isExportDeclaration(statement)) {
    return Option.none();
  }
  return Option.fromUndefinedOr(statement.moduleSpecifier).pipe(Option.filter(isStringLiteral));
};

/** Reads the module an import or export declaration refers to. */
export const moduleSpecifierOf = (statement: Node): Option.Option<string> =>
  Option.map(moduleSpecifierLiteralOf(statement), (specifier) => specifier.text);

/** Lists the modules a file imports or re-exports from. */
export const importedModulesOf = (sourceFile: SourceFile): readonly string[] =>
  pipe(
    sourceFile.statements,
    Arr.map((statement) => moduleSpecifierOf(statement)),
    Arr.getSomes,
  );
