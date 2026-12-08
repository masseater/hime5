import { Array as Arr, Function as Fn, Option, pipe } from "effect";

import { IndexKind } from "./compiler.ts";
import type { Checker, Type } from "./compiler.ts";

/** A literal value a type can hold: a string or a number. */
export type Value = string | number;

/** A set of literal values a type allows, and whether it also admits values outside them. */
export interface Vocabulary {
  readonly values: readonly Value[];
  readonly admitsUnnamedValues: boolean;
}

/**
 * Properties through which a schema exposes the type it decodes to.
 * @hime5 repo-kit.values.schema-type-properties
 */
const SCHEMA_TYPE_PROPERTIES = ["Type", "_output"] as const;

/**
 * Fewest values that make a set of choices rather than a single constant.
 * @hime5 repo-kit.values.minimum-set-size
 */
const MINIMUM_SET_SIZE = 2;

/**
 * Argument count that marks a call of a dual function as data first.
 * @hime5 repo-kit.values.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Identifies a value with its type, so the string "1" and the number 1 differ. */
export const valueKey = (value: Value): string => `${typeof value}:${String(value)}`;

/** Reads the value of a string or number literal type. */
const literalValueOf = (type: Type): Option.Option<Value> => {
  if (type.isStringLiteralType() || type.isNumberLiteralType()) {
    return Option.some(type.value);
  }
  return Option.none();
};

/** Reads the distinct literal values of a list of types, if they form a set. */
export const literalValuesOf = (types: readonly Type[]): Option.Option<readonly Value[]> => {
  const values = pipe(
    types,
    Arr.map((member) => literalValueOf(member)),
    Arr.getSomes,
    Arr.dedupeWith((left, right) => valueKey(left) === valueKey(right)),
  );
  if (values.length !== types.length || values.length < MINIMUM_SET_SIZE) {
    return Option.none();
  }
  return Option.some(values);
};

/** Reads the values of a union of literals. */
export const literalUnionOf = (type: Type): Option.Option<readonly Value[]> => {
  if (!type.isUnionType()) {
    return Option.none();
  }
  return literalValuesOf(type.getTypes());
};

/** Reads the element type of an array type. */
const elementTypeOf = (checker: Checker, type: Type): Option.Option<Type> => {
  if (!checker.isArrayLikeType(type)) {
    return Option.none();
  }
  return Option.fromUndefinedOr(checker.getIndexTypeOfType(type, IndexKind.Number));
};

/** Reads the type a schema decodes to. */
export const schemaTypeOf =
  (checker: Checker) =>
  (type: Type): Option.Option<Type> =>
    Arr.findFirst(SCHEMA_TYPE_PROPERTIES, (name) =>
      Option.fromUndefinedOr(checker.getPropertyOfType(type, name)),
    ).pipe(Option.map((property) => checker.getTypeOfSymbol(property)));

/** Reads the finite set of values a type, its elements or its schema allow. */
export const finiteValuesOf =
  (checker: Checker) =>
  (type: Type): Option.Option<readonly Value[]> =>
    literalUnionOf(type).pipe(
      Option.orElse(() => elementTypeOf(checker, type).pipe(Option.flatMap(literalUnionOf))),
      Option.orElse(() => schemaTypeOf(checker)(type).pipe(Option.flatMap(literalUnionOf))),
    );

/** Reads the set of values a union type allows, ignoring undefined and null. */
export const vocabularyOf =
  (checker: Checker) =>
  (type: Type): Option.Option<Vocabulary> => {
    if (!type.isUnionType()) {
      return Option.none();
    }
    const optionalIds = new Set([checker.getUndefinedType().id, checker.getNullType().id]);
    const members = pipe(
      type.getTypes(),
      Arr.filter((member) => !optionalIds.has(member.id)),
    );
    const values = Arr.getSomes(
      pipe(
        members,
        Arr.map((member) => literalValueOf(member)),
      ),
    );
    if (values.length < MINIMUM_SET_SIZE) {
      return Option.none();
    }
    return Option.some({ values, admitsUnnamedValues: values.length !== members.length });
  };

/** Tells whether every value of one set is in another. */
export const isSubsetOf: {
  (superset: readonly Value[]): (subset: readonly Value[]) => boolean;
  (subset: readonly Value[], superset: readonly Value[]): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (subset: readonly Value[], superset: readonly Value[]): boolean => {
  const held = new Set(
    pipe(
      superset,
      Arr.map((value) => valueKey(value)),
    ),
  );
  return pipe(
    subset,
    Arr.every((value) => held.has(valueKey(value))),
  );
});

/** Tells whether two sets hold the same values in any order. */
export const sameValues: {
  (right: readonly Value[]): (left: readonly Value[]) => boolean;
  (left: readonly Value[], right: readonly Value[]): boolean;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (left: readonly Value[], right: readonly Value[]): boolean =>
    left.length === right.length && isSubsetOf(left, right),
);

/** Writes a value as it would appear in code. */
const valueText = (value: Value): string => {
  if (typeof value === "string") {
    return `"${value}"`;
  }
  return String(value);
};

/** Writes a set of values as a union, for findings. */
export const formatValues = (values: readonly Value[]): string =>
  pipe(values, Arr.map(valueText), Arr.join(" | "));
