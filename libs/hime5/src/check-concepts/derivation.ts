import {
  isArrowFunction,
  isFunctionExpression,
  isSatisfiesExpression,
  isTypeAliasDeclaration,
  isVariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Declaration,
  Node,
  TypeAliasDeclaration,
  TypeSymbol,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import { declarationKey, locationOf } from "@r_masseater/repo-kit/project";
import { declarationsOf, referencedSymbols } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, pipe } from "effect";

const contractOf = (node: Node): readonly Node[] => {
  const { parent } = node;
  if (isSatisfiesExpression(parent) && parent.expression === node) {
    return [parent.type];
  }
  if (isVariableDeclaration(parent) && parent.initializer === node) {
    return Option.toArray(Option.fromUndefinedOr(parent.type));
  }
  return [];
};

export const derivedDeclarationsOf =
  (checker: Checker) =>
  (node: Node): ReadonlySet<string> => {
    const scopes = Arr.prepend(contractOf(node), node);
    return new Set(
      pipe(
        scopes,
        Arr.flatMap((scope) => referencedSymbols(checker)(scope)),
        Arr.flatMap((symbol) => declarationsOf(symbol)),
        Arr.map((declaration) => declarationKey(locationOf(declaration))),
      ),
    );
  };

/** @hime5 hime5.derivation.derivation-depth */
const DERIVATION_DEPTH = 4;

/** @hime5 hime5.derivation.derivation */
interface Derivation {
  readonly key: string;
  readonly body: Node;
}

const keyOf = (declaration: VariableDeclaration | TypeAliasDeclaration): string =>
  `${declaration.getSourceFile().fileName}#${declaration.name.getText()}`;

const isFunctionLike = (node: Node): boolean => isArrowFunction(node) || isFunctionExpression(node);

const derivationOf = (declaration: Declaration): Option.Option<Derivation> => {
  if (declaration.getSourceFile().isDeclarationFile) {
    return Option.none();
  }
  if (isTypeAliasDeclaration(declaration)) {
    return Option.some({ key: keyOf(declaration), body: declaration.type });
  }
  if (!isVariableDeclaration(declaration)) {
    return Option.none();
  }
  return Option.fromUndefinedOr(declaration.initializer).pipe(
    Option.filter((body) => !isFunctionLike(body)),
    Option.map((body) => ({ key: keyOf(declaration), body })),
  );
};

const sourceKeysUnder =
  (checker: Checker) =>
  (node: Node, ancestors: readonly TypeSymbol[]): readonly string[] =>
    pipe(
      referencedSymbols(checker)(node),
      Arr.filter((symbol) => !ancestors.includes(symbol)),
      Arr.flatMap((symbol) =>
        pipe(
          declarationsOf(symbol),
          Arr.flatMap((declaration) => Option.toArray(derivationOf(declaration))),
          Arr.flatMap(({ key, body }) => {
            if (ancestors.length >= DERIVATION_DEPTH) {
              return [key];
            }
            return [key, ...sourceKeysUnder(checker)(body, [...ancestors, symbol])];
          }),
        ),
      ),
    );

export const derivationSourcesOf =
  (checker: Checker) =>
  (declaration: VariableDeclaration): readonly string[] =>
    pipe(
      derivationOf(declaration),
      Option.match({
        onNone: (): readonly string[] => [],
        onSome: ({ key, body }) =>
          pipe(
            sourceKeysUnder(checker)(body, []),
            Arr.filter((found) => found !== key),
            Arr.dedupe,
          ),
      }),
    );
