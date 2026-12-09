import { isIdentifier, isVariableDeclaration, SyntaxKind } from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Declaration,
  Node,
  Program,
  SourceFile,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import { problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import type { Project } from "@r_masseater/repo-kit/project";
import { columnOf, descendantsOf, lineOf } from "@r_masseater/repo-kit/syntax";
import { finiteOrObjectValuesOf } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { annotationsOf, isModuleConst, isModuleType, OWNER_TAG } from "./concept-tags.ts";
import type { Annotated } from "./concept-tags.ts";
import { TEST_FILE } from "./name-lists.ts";
import { isContractedConst, isDerivedType } from "./type-derivation.ts";
import type { ModuleType } from "./type-derivation.ts";
import { upstreamOwnersIn } from "./upstream-owners.ts";

/** @hime5 hime5.owners.concept */
export interface Concept {
  readonly conceptId: string;
  readonly key: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly packageName: Option.Option<string>;
  readonly upstream?: boolean;
}

/** @hime5 hime5.owners.owner */
export interface Owner extends Concept {
  readonly values: readonly Value[];
}

/** @hime5 hime5.owners.owner-scan */
export interface OwnerScan {
  readonly concepts: readonly Concept[];
  readonly owners: readonly Owner[];
  readonly problems: readonly Problem[];
}

/** @hime5 hime5.owners.first-owner-count */
const FIRST_OWNER_COUNT = 1;

export const hasOwnerTag = (text: string): boolean => Str.includes(`@${OWNER_TAG}`)(text);

export const ownerKeyOf = (declaration: Declaration): Option.Option<string> => {
  if (!isVariableDeclaration(declaration) || !isIdentifier(declaration.name)) {
    return Option.none();
  }
  return Option.some(`${declaration.getSourceFile().fileName}#${declaration.name.text}`);
};

/** @hime5 hime5.owners.annotatable-kinds */
const ANNOTATABLE_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.VariableDeclaration,
  SyntaxKind.FunctionDeclaration,
  SyntaxKind.ClassDeclaration,
  SyntaxKind.InterfaceDeclaration,
  SyntaxKind.TypeAliasDeclaration,
  SyntaxKind.EnumDeclaration,
  SyntaxKind.PropertySignature,
  SyntaxKind.PropertyAssignment,
  SyntaxKind.PropertyDeclaration,
]);

const isAnnotatable = (node: Node): boolean => ANNOTATABLE_KINDS.has(node.kind);

const ownerValuesOf =
  (checker: Checker, program: Program) =>
  (declaration: VariableDeclaration): Option.Option<readonly Value[]> => {
    if (
      TEST_FILE.test(declaration.getSourceFile().fileName) ||
      isContractedConst(checker, program)(declaration)
    ) {
      return Option.none();
    }
    return finiteOrObjectValuesOf(checker)(checker.getTypeAtLocation(declaration.name));
  };

const annotationProblem = (message: string): ((node: Node) => Problem) =>
  problemAt({ rule: "owner-annotation", message });

/** @hime5 hime5.owners.nothing-scanned */
const NOTHING_SCANNED: OwnerScan = { concepts: [], owners: [], problems: [] };

const failed = (problem: Problem): OwnerScan => ({ ...NOTHING_SCANNED, problems: [problem] });

const conceptOf =
  (project: Project) =>
  (node: VariableDeclaration | ModuleType, conceptId: string, key: string): Concept => ({
    conceptId,
    key,
    name: node.name.getText(),
    file: node.getSourceFile().fileName,
    line: lineOf(node),
    column: columnOf(node),
    packageName: project.packageName,
  });

const typeConceptOf =
  (project: Project) =>
  (node: ModuleType, conceptId: string): OwnerScan => {
    if (isDerivedType(project.checker, project.program)(node)) {
      return NOTHING_SCANNED;
    }
    if (conceptId === "") {
      return failed(annotationProblem(`@${OWNER_TAG} needs a concept id.`)(node));
    }
    const key = `${node.getSourceFile().fileName}#${node.name.text}`;
    return { ...NOTHING_SCANNED, concepts: [conceptOf(project)(node, conceptId, key)] };
  };

const ownerOf =
  (project: Project) =>
  (annotated: Annotated): OwnerScan => {
    const { node, conceptId } = annotated;
    if (isModuleType(node)) {
      return typeConceptOf(project)(node, conceptId);
    }
    if (!isModuleConst(node)) {
      return failed(
        annotationProblem(
          `@${OWNER_TAG} registers a concept only on a module-scope const or a module-scope type that no value derives.`,
        )(node),
      );
    }
    if (conceptId === "") {
      return failed(annotationProblem(`@${OWNER_TAG} needs a concept id.`)(node));
    }
    return Option.match(ownerKeyOf(node), {
      onNone: () => NOTHING_SCANNED,
      onSome: (key) => {
        const concept = conceptOf(project)(node, conceptId, key);
        return {
          concepts: [concept],
          owners: pipe(
            ownerValuesOf(project.checker, project.program)(node),
            Option.match({ onNone: () => [], onSome: (values) => [{ ...concept, values }] }),
          ),
          problems: [],
        };
      },
    });
  };

const annotatedIn = (sourceFile: SourceFile): readonly Annotated[] =>
  pipe(
    descendantsOf(sourceFile),
    Arr.filter((node) => isAnnotatable(node)),
    Arr.flatMap((node) => annotationsOf(node)),
  );

const conceptProblem =
  (message: string) =>
  (concept: Concept): Problem => ({
    file: concept.file,
    line: concept.line,
    column: concept.column,
    rule: "owner-annotation",
    message,
  });

const conflictProblems = (concepts: readonly Concept[]): readonly Problem[] =>
  pipe(
    concepts,
    Arr.flatMap((concept, index) => {
      if (concept.upstream === true) {
        return [];
      }
      return pipe(
        Arr.take(concepts, index),
        Arr.filter((other) => other.conceptId === concept.conceptId),
        Arr.take(FIRST_OWNER_COUNT),
        Arr.map(() =>
          conceptProblem(`The concept ${concept.conceptId} is already defined.`)(concept),
        ),
      );
    }),
  );

const mergeScans = (results: readonly OwnerScan[]): OwnerScan => ({
  concepts: pipe(
    results,
    Arr.flatMap((result) => result.concepts),
  ),
  owners: pipe(
    results,
    Arr.flatMap((result) => result.owners),
  ),
  problems: pipe(
    results,
    Arr.flatMap((result) => result.problems),
  ),
});

export const ownersIn = (project: Project, taggedFiles?: ReadonlySet<string>): OwnerScan => {
  const upstream = upstreamOwnersIn(project, taggedFiles);
  const local = pipe(
    project.sourceFiles,
    Arr.flatMap((sourceFile) =>
      pipe(
        annotatedIn(sourceFile),
        Arr.map((annotated) => ownerOf(project)(annotated)),
      ),
    ),
  );
  return mergeScans([{ ...upstream, problems: [] }, ...local]);
};

const sameKey = (left: Concept, right: Concept): boolean => left.key === right.key;

export const combineOwnerScans = (scans: readonly OwnerScan[]): OwnerScan => {
  const allConcepts = Arr.dedupeWith(
    pipe(
      scans,
      Arr.flatMap((scan) => scan.concepts),
    ),
    sameKey,
  );
  const concepts = [
    ...pipe(
      allConcepts,
      Arr.filter((concept) => concept.upstream === true),
    ),
    ...pipe(
      allConcepts,
      Arr.filter((concept) => concept.upstream !== true),
    ),
  ];
  const owners = Arr.dedupeWith(
    pipe(
      scans,
      Arr.flatMap((scan) => scan.owners),
    ),
    sameKey,
  );
  const problems = [
    ...pipe(
      scans,
      Arr.flatMap((scan) => scan.problems),
    ),
    ...conflictProblems(concepts),
  ];
  return { concepts, owners, problems };
};

export const ownerDeclarationsIn =
  (owners: readonly Owner[]) =>
  (project: Project): readonly VariableDeclaration[] => {
    const keys = new Set(
      pipe(
        owners,
        Arr.map((owner) => owner.key),
      ),
    );
    return pipe(
      project.sourceFiles,
      Arr.flatMap((sourceFile) =>
        pipe(
          descendantsOf(sourceFile),
          Arr.filter((node) => isVariableDeclaration(node)),
          Arr.filter((declaration) =>
            Option.exists(ownerKeyOf(declaration), (key) => keys.has(key)),
          ),
        ),
      ),
    );
  };
