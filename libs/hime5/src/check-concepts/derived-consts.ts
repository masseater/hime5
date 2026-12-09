import {
  isCallExpression,
  isNewExpression,
  isPropertyAccessExpression,
} from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Declaration,
  Expression,
  Node,
  Program,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import {
  declarationsOf,
  descendantsOf,
  isOutsideDeclaration,
  referencedSymbols,
  symbolAt,
} from "@r_masseater/repo-kit/syntax";
import { isSubsetOf, sameValues, valueKey } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";

import {
  containerValuesOf,
  spelledValueKeysIn,
  symbolSourceValuesOf,
  unwrapValueExpression,
} from "./const-values.ts";
import { isContractedConst } from "./type-derivation.ts";

const calleeDeclarationsOf =
  (checker: Checker) =>
  (call: Node): readonly Declaration[] => {
    if (!isCallExpression(call) && !isNewExpression(call)) {
      return [];
    }
    const fromSignature = Option.fromUndefinedOr(
      checker.getResolvedSignature(call).declaration,
    ).pipe(
      Option.flatMap((handle) => Option.fromUndefinedOr(handle.resolve())),
      Option.toArray,
    );
    if (Arr.isReadonlyArrayNonEmpty(fromSignature)) {
      return fromSignature;
    }
    return symbolAt(checker)(call.expression).pipe(
      Option.map(declarationsOf),
      Option.getOrElse((): readonly Declaration[] => []),
    );
  };

const callsLocalFunction =
  (checker: Checker, program: Program) =>
  (root: Node): boolean => {
    const allNodes = Arr.prepend(descendantsOf(root), root);
    return pipe(
      allNodes,
      Arr.filter((node) => isCallExpression(node) || isNewExpression(node)),
      Arr.some((call) => {
        const declarations = calleeDeclarationsOf(checker)(call);
        return (
          Arr.isReadonlyArrayEmpty(declarations) ||
          pipe(
            declarations,
            Arr.some((declaration) => !isOutsideDeclaration(program)(declaration)),
          )
        );
      }),
    );
  };

const receiverAlreadyHolds =
  (checker: Checker) =>
  (init: Expression, values: readonly Value[]): boolean => {
    if (!isCallExpression(init) || !isPropertyAccessExpression(init.expression)) {
      return false;
    }
    return containerValuesOf(checker)(checker.getTypeAtLocation(init.expression.expression)).pipe(
      Option.exists((held) => sameValues(held, values)),
    );
  };

const referencedValuesOf =
  (checker: Checker) =>
  (init: Expression, declaration: VariableDeclaration): readonly Value[] => {
    const selfSymbol = symbolAt(checker)(declaration.name);
    return pipe(
      referencedSymbols(checker)(init),
      Arr.filter((symbol) => !Option.exists(selfSymbol, (self) => self === symbol)),
      Arr.flatMap((symbol) =>
        Option.getOrElse(symbolSourceValuesOf(checker)(symbol), (): readonly Value[] => []),
      ),
    );
  };

const derivesInitializerValues =
  (checker: Checker, program: Program, declaration: VariableDeclaration) =>
  (init: Expression, values: readonly Value[]): boolean => {
    if (callsLocalFunction(checker, program)(init)) {
      return false;
    }
    const held = referencedValuesOf(checker)(init, declaration);
    if (Arr.isReadonlyArrayEmpty(held) || !isSubsetOf(values, held)) {
      return false;
    }
    if (receiverAlreadyHolds(checker)(init, values)) {
      return true;
    }
    const spelled = spelledValueKeysIn(init);
    return !pipe(
      values,
      Arr.some((value) => spelled.has(valueKey(value))),
    );
  };

export const isDerivedValueConst =
  (checker: Checker, program: Program) =>
  (declaration: VariableDeclaration): boolean => {
    if (
      declaration.getSourceFile().isDeclarationFile ||
      isContractedConst(checker, program)(declaration)
    ) {
      return false;
    }
    return Option.fromUndefinedOr(declaration.initializer).pipe(
      Option.map(unwrapValueExpression),
      Option.exists((init) =>
        Option.match(containerValuesOf(checker)(checker.getTypeAtLocation(declaration.name)), {
          onNone: () => false,
          onSome: (values) => derivesInitializerValues(checker, program, declaration)(init, values),
        }),
      ),
    );
  };
