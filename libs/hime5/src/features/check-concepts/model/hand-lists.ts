import type { Problem } from "@r_masseater/repo-kit/problem";
import { Array as Arr, pipe } from "effect";

import { declaredNameProblem } from "./declared-names.ts";
import type { UnownedSite } from "./duplicates.ts";
import { listedPathProblem } from "./listed-paths.ts";
import { nameListOf } from "./name-lists.ts";
import type { FileLiterals } from "./name-lists.ts";
import type { RepositoryNames } from "./repository-names.ts";
import { subsetListProblem } from "./subset-lists.ts";

/**
 * Finds untagged literal lists that spell out paths, declared names or a subset of another list,
 * reporting the first check each list fails.
 */
export const handWrittenNameProblems =
  ({
    repository,
    literals,
  }: Readonly<{ repository: RepositoryNames; literals: readonly FileLiterals[] }>) =>
  (sites: readonly UnownedSite[]): readonly Problem[] => {
    const lists = pipe(
      sites,
      Arr.dedupeWith((left, right) => left.file === right.file && left.start === right.start),
      Arr.map(nameListOf),
      Arr.getSomes,
    );
    const { relative } = repository;
    const checks = [
      listedPathProblem(repository),
      declaredNameProblem({ literals, relative }),
      subsetListProblem({ lists, literals, relative }),
    ];
    return pipe(
      lists,
      Arr.map((list) => Arr.findFirst(checks, (check) => check(list))),
      Arr.getSomes,
    );
  };
