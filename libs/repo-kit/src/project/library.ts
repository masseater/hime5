import { Array as Arr, Effect, Option, pipe } from "effect";

import { InternalSymbolName, isModuleDeclaration, isVariableDeclaration } from "#/compiler.ts";
import type { Checker, Declaration, Node, SyntaxKind, TypeSymbol, Type } from "#/compiler.ts";
import type { DependencyEntry } from "#/package-dependencies.ts";
import {
  declarationsOf,
  isGenericDeclaration,
  isTypeDeclaration,
  carriesTag,
  declaresAType,
  propertyNamesOf,
  resolvedSymbol,
} from "#/syntax.ts";
import { schemaTypeOf, vocabularyOf } from "#/values.ts";
import type { Vocabulary } from "#/values.ts";

/**
 * A type exported by a dependency, named by the import specifier and the name it is exported under.
 */
export interface LibraryType {
  readonly specifier: string;
  readonly typeName: string;
}

/**
 * A set of literal values that a dependency already defines, so a repository can reuse it instead
 * of repeating it.
 */
export interface LibraryVocabulary extends LibraryType {
  readonly vocabulary: Vocabulary;
}

/** Where a declaration sits, precise enough to tell two declarations apart across projects. */
export interface DeclarationLocation {
  readonly file: string;
  readonly pos: number;
  readonly kind: SyntaxKind;
}

/**
 * An object type a dependency defines, by its property names, so a repository's copy of it can be
 * spotted.
 */
export interface LibraryShape extends LibraryType {
  readonly form: "declared" | "schema";
  readonly declaration: DeclarationLocation;
  readonly propertyNames: readonly string[];
}

/** Everything the checks need to know about what the dependencies of a project already define. */
export interface LibraryIndex {
  readonly vocabularies: readonly LibraryVocabulary[];
  readonly shapes: readonly LibraryShape[];
  readonly typeNames: readonly string[];
  readonly tagNames: readonly string[];
}

/** The type checker and dependency entry a library index is built from. */
interface Walk {
  readonly checker: Checker;
  readonly entry: DependencyEntry;
}

/** One exported symbol reached while walking the namespaces of a dependency. */
interface Visit {
  readonly exported: TypeSymbol;
  readonly qualifier: string;
  readonly ancestors: readonly TypeSymbol[];
}

/** A symbol a dependency exports, with the qualified name it is reached by. */
interface Exported {
  readonly symbol: TypeSymbol;
  readonly typeName: string;
}

/**
 * Deepest namespace nesting followed in a dependency, to stop on self-referencing namespaces.
 * @hime5 repo-kit.library.namespace-depth-limit
 */
const NAMESPACE_DEPTH_LIMIT = 8;

/**
 * Index of a dependency that defines nothing the checks care about.
 * @hime5 repo-kit.library.empty-index
 */
const EMPTY_INDEX: LibraryIndex = { vocabularies: [], shapes: [], typeNames: [], tagNames: [] };

/** Tells whether a type is a plain object type with properties, the kind a shape can describe. */
export const isObjectType =
  (checker: Checker) =>
  (type: Type): boolean =>
    !type.isUnionType() &&
    !type.isLiteralType() &&
    checker.getApparentType(type).id === type.id &&
    Arr.isReadonlyArrayNonEmpty(checker.getPropertiesOfType(type));

/** Names a library type the way findings mention it. */
export const describeLibraryType = (type: LibraryType): string =>
  `${type.typeName} from ${type.specifier}`;

/** Records where a declaration sits. */
export const locationOf = (declaration: Node): DeclarationLocation => ({
  file: declaration.getSourceFile().fileName,
  pos: declaration.pos,
  kind: declaration.kind,
});

/** Identifies a declaration by its location, for comparing and deduplicating. */
export const declarationKey = (location: DeclarationLocation): string =>
  `${location.file}#${String(location.pos)}#${String(location.kind)}`;

/** The library type a shape comes from and whether it was declared or derived from a schema. */
type ShapeSource = LibraryType & Pick<LibraryShape, "form">;

/** Records the shape of an object type, if it has one. */
const shapeOf =
  (checker: Checker) =>
  (source: ShapeSource, declaration: Declaration, type: Type): readonly LibraryShape[] =>
    Arr.filter(
      [
        {
          ...source,
          declaration: locationOf(declaration),
          propertyNames: propertyNamesOf(checker)(type),
        },
      ],
      () => isObjectType(checker)(type),
    );

/** Indexes the vocabulary and shape of a type a dependency declares directly. */
const declaredTypeIndex = (walk: Walk, exported: Exported): LibraryIndex => {
  const declaration = Arr.findFirst(declarationsOf(exported.symbol), isTypeDeclaration);
  if (Option.isNone(declaration) || isGenericDeclaration(declaration.value)) {
    return EMPTY_INDEX;
  }
  const located = { specifier: walk.entry.specifier, typeName: exported.typeName };
  const type = walk.checker.getDeclaredTypeOfSymbol(exported.symbol);
  const vocabularies = vocabularyOf(walk.checker)(type).pipe(
    Option.map((vocabulary) => ({ ...located, vocabulary })),
    Option.toArray,
  );
  const shapes = shapeOf(walk.checker)({ ...located, form: "declared" }, declaration.value, type);
  return { ...EMPTY_INDEX, vocabularies, shapes };
};

/** Indexes the vocabulary and shape of the type a schema value describes. */
const schemaTypeIndex =
  (walk: Walk, located: LibraryType) =>
  (declaration: Declaration, schemaType: Type): LibraryIndex => ({
    ...EMPTY_INDEX,
    vocabularies: vocabularyOf(walk.checker)(schemaType).pipe(
      Option.map((vocabulary) => ({ ...located, vocabulary })),
      Option.toArray,
    ),
    shapes: shapeOf(walk.checker)({ ...located, form: "schema" }, declaration, schemaType),
  });

/** Indexes an exported schema value through the type it describes. */
const schemaValueIndex = (walk: Walk, exported: Exported): LibraryIndex => {
  const declaration = Arr.findFirst(declarationsOf(exported.symbol), isVariableDeclaration);
  if (Option.isNone(declaration)) {
    return EMPTY_INDEX;
  }
  const valueType = walk.checker.getTypeOfSymbolAtLocation(exported.symbol, declaration.value);
  const located = {
    specifier: walk.entry.specifier,
    typeName: `(typeof ${exported.typeName})["Type"]`,
  };
  return Option.match(schemaTypeOf(walk.checker)(valueType), {
    onNone: () => EMPTY_INDEX,
    onSome: (schemaType) => schemaTypeIndex(walk, located)(declaration.value, schemaType),
  });
};

/** Combines the indexes of several exports or dependencies into one. */
const mergeIndexes = (indexes: readonly LibraryIndex[]): LibraryIndex => ({
  vocabularies: pipe(
    indexes,
    Arr.flatMap((index) => index.vocabularies),
  ),
  shapes: pipe(
    indexes,
    Arr.flatMap((index) => index.shapes),
  ),
  typeNames: pipe(
    indexes,
    Arr.flatMap((index) => index.typeNames),
  ),
  tagNames: pipe(
    indexes,
    Arr.flatMap((index) => index.tagNames),
  ),
});

/** Tells whether a symbol is a namespace whose members must be walked too. */
const isNamespace = (symbol: TypeSymbol): boolean =>
  Arr.some(declarationsOf(symbol), isModuleDeclaration);

/** Records the type names and tag names an export introduces. */
const typeNameIndex = (visit: Visit, symbol: TypeSymbol): LibraryIndex => {
  const declarations = declarationsOf(symbol);
  const typeNames = pipe(
    [visit.exported.name],
    Arr.filter(() => declaresAType(declarations)),
  );
  const tagNames = pipe(
    typeNames,
    Arr.filter((name) => carriesTag(name)(declarations)),
  );
  return { ...EMPTY_INDEX, typeNames, tagNames };
};

/** Indexes one export and, for a namespace, every member below it. */
const indexUnder = (walk: Walk, visit: Visit): LibraryIndex => {
  const symbol = resolvedSymbol(walk.checker)(visit.exported);
  const named = { symbol, typeName: `${visit.qualifier}${visit.exported.name}` };
  const own = mergeIndexes([
    declaredTypeIndex(walk, named),
    schemaValueIndex(walk, named),
    typeNameIndex(visit, symbol),
  ]);
  if (
    !isNamespace(symbol) ||
    visit.ancestors.length >= NAMESPACE_DEPTH_LIMIT ||
    visit.ancestors.includes(symbol)
  ) {
    return own;
  }
  const nested = pipe(
    walk.checker.getExportsOfModule(symbol),
    Arr.map((member) =>
      indexUnder(walk, {
        exported: member,
        qualifier: `${named.typeName}.`,
        ancestors: [...visit.ancestors, symbol],
      }),
    ),
  );
  return mergeIndexes([own, ...nested]);
};

/** Finds the value a CommonJS module assigns to its exports. */
const exportAssignmentOf = (moduleSymbol: TypeSymbol): Option.Option<TypeSymbol> =>
  Option.fromUndefinedOr(moduleSymbol.getExports().get(InternalSymbolName.ExportEquals));

/** Builds the index of one dependency from its declaration file. */
const indexOfEntry =
  (checker: Checker) =>
  (entry: DependencyEntry): LibraryIndex => {
    const moduleSymbol = Option.fromUndefinedOr(
      checker.getSymbolOfSourceFile(entry.declarationsPath),
    );
    if (Option.isNone(moduleSymbol)) {
      return EMPTY_INDEX;
    }
    const walk: Walk = { checker, entry };
    const roots = Option.match(exportAssignmentOf(moduleSymbol.value), {
      onNone: () => checker.getExportsOfModule(moduleSymbol.value),
      onSome: (assigned) => [resolvedSymbol(checker)(assigned)],
    });
    return mergeIndexes(
      pipe(
        roots,
        Arr.map((exported) => indexUnder(walk, { exported, qualifier: "", ancestors: [] })),
      ),
    );
  };

/** A library index together with whether it came from the cache. */
export interface CachedIndex {
  readonly index: LibraryIndex;
  readonly cached: boolean;
}

/** Remembers each dependency's index so projects sharing a dependency do not index it again. */
export interface LibraryCache {
  readonly indexOf: (entry: DependencyEntry, compute: () => LibraryIndex) => CachedIndex;
}

/** Creates an empty cache of dependency indexes, keyed by declaration file. */
export const libraryCache = (): LibraryCache => {
  const indexes = new Map<string, LibraryIndex>();
  return {
    indexOf: (entry, compute) =>
      Option.match(Option.fromUndefinedOr(indexes.get(entry.declarationsPath)), {
        onSome: (index) => ({ index, cached: true }),
        onNone: () => {
          const index = compute();
          indexes.set(entry.declarationsPath, index);
          return { index, cached: false };
        },
      }),
  };
};

/** Indexes one dependency through the cache and records whether it was reused. */
const indexEntry =
  (cache: LibraryCache) =>
  (checker: Checker) =>
  (entry: DependencyEntry): Effect.Effect<LibraryIndex> =>
    Effect.sync(() => cache.indexOf(entry, () => indexOfEntry(checker)(entry))).pipe(
      Effect.tap(({ index, cached }) =>
        Effect.annotateCurrentSpan({
          "msch.library.cached": cached,
          "msch.library.vocabularies": index.vocabularies.length,
          "msch.library.shapes": index.shapes.length,
        }),
      ),
      Effect.map(({ index }) => index),
      Effect.withSpan("indexLibraryEntry", {
        attributes: { "msch.library.specifier": entry.specifier },
      }),
    );

/** Builds the combined index of every dependency of a project. */
export const libraryIndex =
  (cache: LibraryCache) =>
  (checker: Checker) =>
  (entries: readonly DependencyEntry[]): Effect.Effect<LibraryIndex> =>
    pipe(
      entries,
      (items) => Effect.forEach(items, indexEntry(cache)(checker), { concurrency: 1 }),
      Effect.map(mergeIndexes),
      Effect.withSpan("libraryIndex"),
    );
