import type { Checker, Type, TypeSymbol } from "@r_masseater/repo-kit/compiler";
import type { LibraryShape } from "@r_masseater/repo-kit/project";
import { declarationsOf, packageOf } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, pipe } from "effect";

/**
 * Identities of the any and unknown types, which accept everything and so must never count as a
 * match with a library property.
 */
export interface OpenTypeIds {
  readonly any: number;
  readonly unknown: number;
}

/**
 * Reads the any and unknown type identities from the checker once, so property comparisons can
 * exclude them cheaply.
 */
export const openTypeIdsOf = (checker: Checker): OpenTypeIds => ({
  any: checker.getAnyType().id,
  unknown: checker.getUnknownType().id,
});

/**
 * Checker and open type identities that a comparison between a local property and a library
 * property needs.
 */
export interface PropertyContext {
  readonly checker: Checker;
  readonly open: OpenTypeIds;
}

/**
 * Tells whether a local property's type and a library property's type are mutually assignable and
 * neither is any or unknown, meaning the local shape repeats the library's.
 */
export const sameProperty =
  ({ checker, open }: PropertyContext) =>
  (localType: Type, library: TypeSymbol): boolean => {
    const libraryType = checker.getTypeOfSymbol(library);
    return (
      libraryType.id !== open.any &&
      libraryType.id !== open.unknown &&
      checker.isTypeAssignableTo(localType, libraryType) &&
      checker.isTypeAssignableTo(libraryType, localType)
    );
  };

/**
 * Tells whether a library property is declared in the same package as the library shape, so
 * properties inherited from elsewhere are not attributed to it.
 */
export const declaredBy =
  (shape: LibraryShape) =>
  (library: TypeSymbol): boolean => {
    const owner = packageOf(shape.declaration.file);
    return pipe(
      declarationsOf(library),
      Arr.some((declaration) => packageOf(declaration.getSourceFile().fileName) === owner),
    );
  };
