import { getNameOfDeclaration, isTypeAliasDeclaration } from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Declaration,
  Node,
  SourceFile,
  TypeSymbol,
} from "@r_masseater/repo-kit/compiler";
import { declarationsOf, descendantsOf, referencedSymbols } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, pipe } from "effect";

import { conceptIdsOn, declarationPosKey, symbolConceptKey } from "./tags.ts";

/** @hime5 hime5.list-lookup.concept-target */
export interface ConceptTarget {
  readonly conceptId: string;
  readonly key: string;
  readonly declarationKey: string;
  readonly file: string;
  readonly package: string | null;
}

/** @hime5 hime5.list-lookup.concept-lookup */
export interface ConceptLookup {
  readonly byDeclarationKey: ReadonlyMap<string, ConceptTarget>;
  readonly bySymbolKey: ReadonlyMap<string, ConceptTarget>;
  readonly byConceptId: ReadonlyMap<string, ConceptTarget>;
}

/** @hime5 hime5.list-lookup.lookup-context */
export interface LookupContext {
  readonly checker: Checker;
  readonly lookup: ConceptLookup;
  readonly relative: (file: string) => string;
  readonly cachedAlias: (
    symbol: TypeSymbol,
    compute: () => readonly ConceptTarget[],
  ) => readonly ConceptTarget[];
}

export const createLookupContext = (
  checker: Checker,
  lookup: ConceptLookup,
  relative: (file: string) => string,
): LookupContext => {
  const cache = new Map<TypeSymbol, readonly ConceptTarget[]>();
  return {
    checker,
    lookup,
    relative,
    cachedAlias: (symbol, compute) => cache.getOrInsertComputed(symbol, compute),
  };
};

/** @hime5 hime5.list-lookup.alias-search-depth */
const ALIAS_SEARCH_DEPTH = 4;

const dedupeTargets = (targets: readonly ConceptTarget[]): readonly ConceptTarget[] =>
  Arr.dedupeWith(targets, (left, right) => left.conceptId === right.conceptId);

export const buildConceptLookup = (targets: readonly ConceptTarget[]): ConceptLookup => ({
  byDeclarationKey: new Map(
    pipe(
      targets,
      Arr.map((target) => [target.declarationKey, target] as const),
    ),
  ),
  bySymbolKey: new Map(
    pipe(
      targets,
      Arr.map((target) => [target.key, target] as const),
    ),
  ),
  byConceptId: new Map(
    pipe(
      targets,
      Arr.map((target) => [target.conceptId, target] as const),
    ),
  ),
});

const conceptByName = (
  lookup: ConceptLookup,
  relFile: string,
  declaration: Declaration,
): Option.Option<ConceptTarget> =>
  Option.fromUndefinedOr(getNameOfDeclaration(declaration)).pipe(
    Option.flatMap((nameNode) => {
      const key = symbolConceptKey(relFile, nameNode.getText());
      return Option.fromUndefinedOr(lookup.bySymbolKey.get(key));
    }),
  );

const conceptByTag = (
  lookup: ConceptLookup,
  declaration: Declaration,
): Option.Option<ConceptTarget> =>
  Arr.head(conceptIdsOn(declaration)).pipe(
    Option.flatMap((id) => Option.fromUndefinedOr(lookup.byConceptId.get(id))),
  );

const directConceptOfDeclaration = (
  lookup: ConceptLookup,
  relative: (file: string) => string,
  declaration: Declaration,
): Option.Option<ConceptTarget> => {
  const relFile = relative(declaration.getSourceFile().fileName);
  const posKey = declarationPosKey(relFile, declaration.pos);
  return Option.fromUndefinedOr(lookup.byDeclarationKey.get(posKey)).pipe(
    Option.orElse(() => conceptByName(lookup, relFile, declaration)),
    Option.orElse(() => conceptByTag(lookup, declaration)),
  );
};

export const directConceptsOfSymbol = (
  context: LookupContext,
  symbol: TypeSymbol,
): readonly ConceptTarget[] => {
  const resolved = pipe(
    declarationsOf(symbol),
    Arr.map((declaration) =>
      directConceptOfDeclaration(context.lookup, context.relative, declaration),
    ),
    Arr.getSomes,
  );
  return dedupeTargets(resolved);
};

const isFollowableAlias = (declaration: Declaration): boolean =>
  !declaration.getSourceFile().isDeclarationFile && isTypeAliasDeclaration(declaration);

const computeConceptsBehindSymbol = (
  context: LookupContext,
  symbol: TypeSymbol,
  visited: readonly TypeSymbol[],
): readonly ConceptTarget[] => {
  const direct = directConceptsOfSymbol(context, symbol);
  if (Arr.isReadonlyArrayNonEmpty(direct) || visited.length >= ALIAS_SEARCH_DEPTH) {
    return direct;
  }
  const nextVisited = [...visited, symbol];
  return dedupeTargets(
    pipe(
      declarationsOf(symbol),
      Arr.filter(isFollowableAlias),
      Arr.flatMap((declaration) => referencedSymbols(context.checker)(declaration)),
      Arr.filter((referenced) => !nextVisited.includes(referenced)),
      Arr.flatMap((referenced) => computeConceptsBehindSymbol(context, referenced, nextVisited)),
    ),
  );
};

const conceptsBehindSymbol = (
  context: LookupContext,
  symbol: TypeSymbol,
): readonly ConceptTarget[] =>
  context.cachedAlias(symbol, () => computeConceptsBehindSymbol(context, symbol, []));

export const conceptsReferencedIn = (
  context: LookupContext,
  node: Node,
  followAliases: boolean,
): readonly ConceptTarget[] => {
  const resolve = (symbol: TypeSymbol): readonly ConceptTarget[] => {
    if (followAliases) {
      return conceptsBehindSymbol(context, symbol);
    }
    return directConceptsOfSymbol(context, symbol);
  };
  return dedupeTargets(pipe(referencedSymbols(context.checker)(node), Arr.flatMap(resolve)));
};

export const ownDeclarationNodesIn = (
  sourceFile: SourceFile,
  relFile: string,
  lookup: ConceptLookup,
): readonly Node[] =>
  pipe(
    descendantsOf(sourceFile),
    Arr.filter((node) => lookup.byDeclarationKey.has(declarationPosKey(relFile, node.pos))),
  );
