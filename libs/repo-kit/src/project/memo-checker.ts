import { Array as Arr, Function as Fn, Option, Record as Rec, pipe } from "effect";

import { Checker } from "#/compiler.ts";
import type { AnyAPIRequestGenerator, API, Expression, Node } from "#/compiler.ts";

/** @hime5 repo-kit.memo-checker.method */
type Method = ((...args: readonly unknown[]) => unknown) & {
  readonly gen: (...args: readonly unknown[]) => AnyAPIRequestGenerator;
};

const isMethod = (value: unknown): value is Method => typeof value === "function";

/** @hime5 repo-kit.memo-checker.memoized-methods */
const MEMOIZED_METHODS: ReadonlyMap<string, (checker: Checker) => unknown> = new Map<
  string,
  (checker: Checker) => unknown
>([
  ["getAliasedSymbol", (checker): unknown => checker.getAliasedSymbol],
  ["getAnyType", (checker): unknown => checker.getAnyType],
  ["getApparentType", (checker): unknown => checker.getApparentType],
  ["getBaseTypeOfLiteralType", (checker): unknown => checker.getBaseTypeOfLiteralType],
  ["getContextualType", (checker): unknown => checker.getContextualType],
  ["getDeclaredTypeOfSymbol", (checker): unknown => checker.getDeclaredTypeOfSymbol],
  ["getFullyQualifiedName", (checker): unknown => checker.getFullyQualifiedName],
  ["getIndexInfosOfType", (checker): unknown => checker.getIndexInfosOfType],
  ["getIndexTypeOfType", (checker): unknown => checker.getIndexTypeOfType],
  ["getNeverType", (checker): unknown => checker.getNeverType],
  ["getNullType", (checker): unknown => checker.getNullType],
  ["getParameterType", (checker): unknown => checker.getParameterType],
  ["getPropertiesOfType", (checker): unknown => checker.getPropertiesOfType],
  ["getPropertyOfType", (checker): unknown => checker.getPropertyOfType],
  ["getResolvedSignature", (checker): unknown => checker.getResolvedSignature],
  ["getSignaturesOfType", (checker): unknown => checker.getSignaturesOfType],
  ["getSymbolAtLocation", (checker): unknown => checker.getSymbolAtLocation],
  ["getTypeAtLocation", (checker): unknown => checker.getTypeAtLocation],
  ["getTypeFromTypeNode", (checker): unknown => checker.getTypeFromTypeNode],
  ["getTypeOfSymbol", (checker): unknown => checker.getTypeOfSymbol],
  ["getTypeOfSymbolAtLocation", (checker): unknown => checker.getTypeOfSymbolAtLocation],
  ["getUndefinedType", (checker): unknown => checker.getUndefinedType],
  ["getUnknownType", (checker): unknown => checker.getUnknownType],
  ["isArrayLikeType", (checker): unknown => checker.isArrayLikeType],
  ["isTypeAssignableTo", (checker): unknown => checker.isTypeAssignableTo],
]);

/** @hime5 repo-kit.memo-checker.bulk-methods */
const BULK_METHODS: ReadonlySet<string> = new Set([
  "getSymbolAtLocation",
  "getTypeAtLocation",
  "getTypeOfSymbol",
]);

/** @hime5 repo-kit.memo-checker.batch-size */
const BATCH_SIZE = 1000;

/** @hime5 repo-kit.memo-checker.argument-separator */
const SEPARATOR = "|";

/** @hime5 repo-kit.memo-checker.first-identity */
const FIRST_IDENTITY = 1;

/** @hime5 repo-kit.memo-checker.prefetch */
export interface Prefetch {
  readonly typesAt: (nodes: readonly Node[]) => void;
  readonly symbolsAt: (nodes: readonly Node[]) => void;
  readonly contextualTypes: (nodes: readonly Expression[]) => void;
  readonly resolvedSignatures: (nodes: readonly Node[]) => void;
}

/** @hime5 repo-kit.memo-checker.no-prefetch */
const NO_PREFETCH: Prefetch = {
  typesAt: Fn.constVoid,
  symbolsAt: Fn.constVoid,
  contextualTypes: Fn.constVoid,
  resolvedSignatures: Fn.constVoid,
};

/** @hime5 repo-kit.memo-checker.prefetches */
const PREFETCHES = new WeakMap<Checker, Prefetch>();

/** @hime5 repo-kit.memo-checker.identities */
const IDENTITIES = new WeakMap<object, number>();

/** @hime5 repo-kit.memo-checker.identity-counter */
const IDENTITY_COUNTER = { next: FIRST_IDENTITY };

const identityOf = (value: object): number =>
  IDENTITIES.getOrInsertComputed(value, () => {
    const identity = IDENTITY_COUNTER.next;
    IDENTITY_COUNTER.next += FIRST_IDENTITY;
    return identity;
  });

const partOf = (argument: unknown): string => {
  if (typeof argument === "object" && argument !== null) {
    return `#${identityOf(argument)}`;
  }
  return `${typeof argument}:${String(argument)}`;
};

const keyOf = (args: readonly unknown[]): string =>
  pipe(args, Arr.map(partOf), Arr.join(SEPARATOR));

/** @hime5 repo-kit.memo-checker.memo */
interface Memo {
  readonly name: string;
  readonly original: Method;
  readonly has: (args: readonly unknown[]) => boolean;
  readonly get: (args: readonly unknown[]) => unknown;
  readonly set: (args: readonly unknown[], value: unknown) => void;
  readonly through: (args: readonly unknown[]) => unknown;
}

const memoOf = (name: string, original: Method): Memo => {
  const cache = new Map<string, unknown>();
  return {
    name,
    original,
    has: (args): boolean => cache.has(keyOf(args)),
    get: (args): unknown => cache.get(keyOf(args)),
    set: (args, value): void => {
      cache.set(keyOf(args), value);
    },
    through: (args): unknown => cache.getOrInsertComputed(keyOf(args), () => original(...args)),
  };
};

const bulkCall = (memo: Memo, items: readonly object[]): readonly unknown[] => {
  const missing = pipe(
    items,
    Arr.filter((item) => !memo.has([item])),
    Arr.dedupeWith((left, right) => left === right),
  );
  if (Arr.isReadonlyArrayNonEmpty(missing)) {
    const results = memo.original(missing);
    if (Arr.isArray(results)) {
      for (const [index, item] of missing.entries()) {
        memo.set([item], results[index]);
      }
    }
  }
  return pipe(
    items,
    Arr.map((item) => memo.get([item])),
  );
};

const isObjects = (value: unknown): value is readonly object[] => Arr.isArray(value);

const wrapperOf =
  (memo: Memo) =>
  (...args: readonly unknown[]): unknown => {
    const [first] = args;
    if (BULK_METHODS.has(memo.name) && isObjects(first)) {
      return bulkCall(memo, first);
    }
    return memo.through(args);
  };

const batchedCalls = (api: API, memo: Memo, argLists: readonly (readonly unknown[])[]): void => {
  const missing = pipe(
    argLists,
    Arr.filter((args) => !memo.has(args)),
    Arr.dedupeWith((left, right) => keyOf(left) === keyOf(right)),
  );
  for (const chunk of Arr.chunksOf(missing, BATCH_SIZE)) {
    const results: readonly unknown[] = api.batch(
      ...pipe(
        chunk,
        Arr.map((args) => memo.original.gen(...args)),
      ),
    );
    for (const [index, args] of chunk.entries()) {
      memo.set(args, results[index]);
    }
  }
};

const singles = (nodes: readonly Node[]): readonly (readonly unknown[])[] =>
  pipe(
    nodes,
    Arr.map((node): readonly unknown[] => [node]),
  );

const memosOf = (checker: Checker): ReadonlyMap<string, Memo> =>
  new Map(
    pipe(
      [...MEMOIZED_METHODS],
      Arr.flatMap(([name, accessor]) => {
        const original = accessor(checker);
        if (!isMethod(original)) {
          return [];
        }
        return [[name, memoOf(name, original)] as const];
      }),
    ),
  );

/** @internal */
export const memoizedChecker = (api: API, checker: Checker): Checker => {
  const memos = memosOf(checker);
  const descriptors: PropertyDescriptorMap = Rec.fromEntries(
    pipe(
      [...memos],
      Arr.map(([name, memo]): readonly [string, PropertyDescriptor] => [
        name,
        { value: Object.assign(wrapperOf(memo), { gen: memo.original.gen }) },
      ]),
    ),
  );
  const derived: unknown = Object.create(checker, descriptors);
  if (!(derived instanceof Checker)) {
    return checker;
  }
  const batched =
    (name: string) =>
    (nodes: readonly Node[]): void => {
      for (const memo of Option.toArray(Option.fromUndefinedOr(memos.get(name)))) {
        batchedCalls(api, memo, singles(nodes));
      }
    };
  PREFETCHES.set(derived, {
    typesAt: (nodes) => {
      for (const chunk of Arr.chunksOf(nodes, BATCH_SIZE)) {
        derived.getTypeAtLocation(chunk);
      }
    },
    symbolsAt: (nodes) => {
      for (const chunk of Arr.chunksOf(nodes, BATCH_SIZE)) {
        derived.getSymbolAtLocation(chunk);
      }
    },
    contextualTypes: batched("getContextualType"),
    resolvedSignatures: batched("getResolvedSignature"),
  });
  return derived;
};

export const prefetchOf = (checker: Checker): Prefetch =>
  pipe(
    Option.fromUndefinedOr(PREFETCHES.get(checker)),
    Option.getOrElse(() => NO_PREFETCH),
  );
