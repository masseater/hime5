import type { Declaration, SourceFile } from "@r_masseater/repo-kit/compiler";
import type { Project } from "@r_masseater/repo-kit/project";
import { Array as Arr, Option, pipe } from "effect";

import type { OwnerLookupContext } from "./owner-lookup.ts";
import { localOwnersIn, ownerKeyOf } from "./owners.ts";
import type { Owner } from "./owners.ts";
import { upstreamOwnersOfFile } from "./upstream-owners.ts";

const ownersByKeyOf = (owners: readonly Owner[]): ReadonlyMap<string, Owner> =>
  new Map(
    pipe(
      owners,
      Arr.map((owner) => [owner.key, owner] as const),
    ),
  );

const ownersInFile =
  (project: Project) =>
  (sourceFile: SourceFile): readonly Owner[] => {
    if (sourceFile.isDeclarationFile) {
      return upstreamOwnersOfFile(project)(sourceFile);
    }
    return localOwnersIn(project)(sourceFile);
  };

export const ownerLookupOf = (project: Project, known: readonly Owner[]): OwnerLookupContext => {
  const knownByKey = ownersByKeyOf(known);
  const projectFiles: ReadonlySet<string> = new Set(
    pipe(
      project.sourceFiles,
      Arr.map((sourceFile) => sourceFile.fileName),
    ),
  );
  const outsideByFile = new Map<string, ReadonlyMap<string, Owner>>();
  const ownerOfKey = (key: string): Option.Option<Owner> =>
    Option.fromUndefinedOr(knownByKey.get(key));
  const outsideOwnerOf = (declaration: Declaration, key: string): Option.Option<Owner> => {
    const sourceFile = declaration.getSourceFile();
    if (projectFiles.has(sourceFile.fileName)) {
      return Option.none();
    }
    const owners = outsideByFile.getOrInsertComputed(sourceFile.fileName, () =>
      ownersByKeyOf(ownersInFile(project)(sourceFile)),
    );
    return Option.fromUndefinedOr(owners.get(key));
  };
  return {
    checker: project.checker,
    ownerOfKey,
    ownerOfDeclaration: (declaration) =>
      pipe(
        ownerKeyOf(declaration),
        Option.flatMap((key) =>
          Option.orElse(ownerOfKey(key), () => outsideOwnerOf(declaration, key)),
        ),
      ),
  };
};
