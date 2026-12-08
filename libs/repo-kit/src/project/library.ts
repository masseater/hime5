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

/** @hime5 repo-kit.library.library-type */
export interface LibraryType {
  readonly specifier: string;
  readonly typeName: string;
}

/** @hime5 repo-kit.library.library-vocabulary */
export interface LibraryVocabulary extends LibraryType {
  readonly vocabulary: Vocabulary;
}

/** @hime5 repo-kit.library.declaration-location */
export interface DeclarationLocation {
  readonly file: string;
  readonly pos: number;
  readonly kind: SyntaxKind;
}

/** @hime5 repo-kit.library.library-shape */
export interface LibraryShape extends LibraryType {
  readonly form: "declared" | "schema";
  readonly declaration: DeclarationLocation;
  readonly propertyNames: readonly string[];
}

/** @hime5 repo-kit.library.library-index */
export interface LibraryIndex {
  readonly vocabularies: readonly LibraryVocabulary[];
  readonly shapes: readonly LibraryShape[];
  readonly typeNames: readonly string[];
  readonly tagNames: readonly string[];
}

/** @hime5 repo-kit.library.walk */
interface Walk {
  readonly checker: Checker;
  readonly entry: DependencyEntry;
}

/** @hime5 repo-kit.library.visit */
interface Visit {
  readonly exported: TypeSymbol;
  readonly qualifier: string;
  readonly ancestors: readonly TypeSymbol[];
}

/** @hime5 repo-kit.library.exported */
interface Exported {
  readonly symbol: TypeSymbol;
  readonly typeName: string;
}

/** @hime5 repo-kit.library.namespace-depth-limit */
const NAMESPACE_DEPTH_LIMIT = 8;

/** @hime5 repo-kit.library.empty-index */
const EMPTY_INDEX: LibraryIndex = { vocabularies: [], shapes: [], typeNames: [], tagNames: [] };

export const isObjectType =
  (checker: Checker) =>
  (type: Type): boolean =>
    !type.isUnionType() &&
    !type.isLiteralType() &&
    checker.getApparentType(type).id === type.id &&
    Arr.isReadonlyArrayNonEmpty(checker.getPropertiesOfType(type));

export const describeLibraryType = (type: LibraryType): string =>
  `${type.typeName} from ${type.specifier}`;

export const locationOf = (declaration: Node): DeclarationLocation => ({
  file: declaration.getSourceFile().fileName,
  pos: declaration.pos,
  kind: declaration.kind,
});

export const declarationKey = (location: DeclarationLocation): string =>
  `${location.file}#${String(location.pos)}#${String(location.kind)}`;

/** @hime5 repo-kit.library.shape-source */
type ShapeSource = LibraryType & Pick<LibraryShape, "form">;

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

const isNamespace = (symbol: TypeSymbol): boolean =>
  Arr.some(declarationsOf(symbol), isModuleDeclaration);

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

const exportAssignmentOf = (moduleSymbol: TypeSymbol): Option.Option<TypeSymbol> =>
  Option.fromUndefinedOr(moduleSymbol.getExports().get(InternalSymbolName.ExportEquals));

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

/** @hime5 repo-kit.library.cached-index */
export interface CachedIndex {
  readonly index: LibraryIndex;
  readonly cached: boolean;
}

/** @hime5 repo-kit.library.library-cache */
export interface LibraryCache {
  readonly indexOf: (entry: DependencyEntry, compute: () => LibraryIndex) => CachedIndex;
}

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
