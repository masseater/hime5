import { isSatisfiesExpression, isVariableDeclaration } from "@r_masseater/repo-kit/compiler";
import type { Checker, Node } from "@r_masseater/repo-kit/compiler";
import { declarationKey, locationOf } from "@r_masseater/repo-kit/project";
import { declarationsOf, referencedSymbols } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, pipe } from "effect";

/**
 * Finds the type annotation or satisfies clause that a value is checked against, since the types it
 * names also count as sources the value is built from.
 */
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

/**
 * Collects the keys of every declaration a value and its declared contract refer to, so a constant
 * built from a library's names can be recognized as derived from them.
 */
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
