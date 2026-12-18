import { isTypeAliasDeclaration, isVariableDeclaration } from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Declaration,
  Expression,
  Node,
  SourceFile,
  TypeSymbol,
} from "@r_masseater/repo-kit/compiler";
import { problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import {
  declarationsOf,
  descendantsOf,
  isInsideAny,
  referencedSymbols,
  uniqueByReference,
} from "@r_masseater/repo-kit/syntax";
import { finiteValuesOf, isSubsetOf, vocabularyOf } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";
import { isExpression } from "tsrs/ast/is";

import { literalValueAt } from "./const-values.ts";
import { validConceptIdOf } from "./distinct-tags.ts";
import { hasOwnerTag } from "./owners.ts";
import type { Owner } from "./owners.ts";
import { expectedContextOf, isValuePosition } from "./slots.ts";

/** @hime5 hime5.owner-lookup.lookup-context */
export interface OwnerLookupContext {
  readonly checker: Checker;
  readonly ownerOfKey: (key: string) => Option.Option<Owner>;
  readonly ownerOfDeclaration: (declaration: Declaration) => Option.Option<Owner>;
}

/** @hime5 hime5.owner-lookup.holder-summary */
export interface HolderSummary {
  readonly conceptId: string;
  readonly name: string;
  readonly values: readonly Value[];
}

/** @hime5 hime5.owner-lookup.owner-search-depth */
const OWNER_SEARCH_DEPTH = 4;

/** @hime5 hime5.owner-lookup.across-packages */
export const ACROSS_PACKAGES =
  "If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.";

const directOwners =
  (context: OwnerLookupContext) =>
  (symbol: TypeSymbol): readonly Owner[] =>
    Arr.getSomes(
      pipe(
        declarationsOf(symbol),
        Arr.map((declaration) => context.ownerOfDeclaration(declaration)),
      ),
    );

const isFollowable = (declaration: Declaration): boolean => {
  const sourceFile = declaration.getSourceFile();
  const allowedFile = !sourceFile.isDeclarationFile || hasOwnerTag(sourceFile.text);
  return allowedFile && (isTypeAliasDeclaration(declaration) || isVariableDeclaration(declaration));
};

export const ownersBehind =
  (context: OwnerLookupContext) =>
  (symbol: TypeSymbol, ancestors: readonly TypeSymbol[]): readonly Owner[] => {
    const direct = directOwners(context)(symbol);
    if (Arr.isReadonlyArrayNonEmpty(direct) || ancestors.length >= OWNER_SEARCH_DEPTH) {
      return direct;
    }
    const visited = [...ancestors, symbol];
    return uniqueByReference(
      pipe(
        declarationsOf(symbol),
        Arr.filter((declaration) => isFollowable(declaration)),
        Arr.flatMap((declaration) => referencedSymbols(context.checker)(declaration)),
        Arr.filter((referenced) => !visited.includes(referenced)),
        Arr.flatMap((referenced) => ownersBehind(context)(referenced, visited)),
      ),
    );
  };

export const taggedTypeHoldersOf =
  (checker: Checker) =>
  (sources: readonly TypeSymbol[]): readonly HolderSummary[] =>
    pipe(
      sources,
      Arr.flatMap((source) =>
        pipe(
          declarationsOf(source),
          Arr.filter(isTypeAliasDeclaration),
          Arr.flatMap((declaration) =>
            Option.toArray(
              validConceptIdOf(declaration).pipe(
                Option.flatMap((conceptId) =>
                  finiteValuesOf(checker)(checker.getDeclaredTypeOfSymbol(source)).pipe(
                    Option.map((values): HolderSummary => ({
                      conceptId,
                      name: declaration.name.getText(),
                      values,
                    })),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );

export const describeHolders = (
  holders: readonly { readonly conceptId: string; readonly name: string }[],
): string =>
  pipe(
    holders,
    Arr.map((holder) => `${holder.conceptId} (${holder.name})`),
    Arr.join(", "),
  );

export const expectedOwnerMatchOf =
  (context: OwnerLookupContext) =>
  (expression: Expression): Option.Option<readonly Owner[]> =>
    literalValueAt(expression).pipe(
      Option.flatMap((value) =>
        expectedContextOf(context.checker)(expression).pipe(
          Option.filter(({ type }) =>
            vocabularyOf(context.checker)(type).pipe(
              Option.exists((vocabulary) => !vocabulary.admitsUnnamedValues),
            ),
          ),
          Option.map(({ symbols }) =>
            pipe(
              symbols,
              Arr.flatMap((symbol) => ownersBehind(context)(symbol, [])),
              uniqueByReference,
              Arr.filter((owner) => isSubsetOf([value], owner.values)),
            ),
          ),
          Option.filter((owners) => Arr.isReadonlyArrayNonEmpty(owners)),
        ),
      ),
    );

const ownedLiteralProblem =
  (context: OwnerLookupContext) =>
  (expression: Expression): Option.Option<Problem> =>
    expectedOwnerMatchOf(context)(expression).pipe(
      Option.map((owners) =>
        problemAt({
          rule: "owned-literal",
          message: `${expression.getText()} is a value of ${describeHolders(owners)}. Write it through the owner's binding instead of as a literal.`,
        })(expression),
      ),
    );

export const ownedLiteralProblems =
  (context: OwnerLookupContext) =>
  (sourceFile: SourceFile, excluded: readonly Node[]): readonly Problem[] =>
    Arr.getSomes(
      pipe(
        descendantsOf(sourceFile),
        Arr.filter(isExpression),
        Arr.filter((node) => Option.isSome(literalValueAt(node))),
        Arr.filter((node) => isValuePosition(node)),
        Arr.filter((node) => !isInsideAny(excluded)(node)),
        Arr.map((node) => ownedLiteralProblem(context)(node)),
      ),
    );
