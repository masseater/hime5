import { isIdentifier, isVariableDeclaration, SyntaxKind } from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Declaration,
  Node,
  SourceFile,
  Type,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import { problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import type { Project } from "@r_masseater/repo-kit/project";
import { columnOf, descendantsOf, lineOf } from "@r_masseater/repo-kit/syntax";
import { finiteValuesOf, literalValuesOf } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";

import { annotationsOf, isModuleConst, OWNER_TAG } from "./concept-tags.ts";
import type { Annotated } from "./concept-tags.ts";
import { TEST_FILE } from "./name-lists.ts";

/**
 * A concept registered by a tag on a module constant, with where it is defined and the package it
 * belongs to.
 */
export interface Concept {
  readonly conceptId: string;
  readonly key: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly packageName: Option.Option<string>;
}

/**
 * A registered concept whose constant holds a finite set of literal values that other code must
 * take from it.
 */
export interface Owner extends Concept {
  readonly values: readonly Value[];
}

/** Concepts, value owners and annotation problems found in one or more projects. */
export interface OwnerScan {
  readonly concepts: readonly Concept[];
  readonly owners: readonly Owner[];
  readonly problems: readonly Problem[];
}

/**
 * Number of earlier definitions considered when reporting a duplicated concept id, so each
 * duplicate is reported once.
 * @hime5 hime5.owners.first-owner-count
 */
const FIRST_OWNER_COUNT = 1;

/**
 * Identifies a constant by its file and name, so the same declaration seen from several projects
 * counts once.
 */
export const ownerKeyOf = (declaration: Declaration): Option.Option<string> => {
  if (!isVariableDeclaration(declaration) || !isIdentifier(declaration.name)) {
    return Option.none();
  }
  return Option.some(`${declaration.getSourceFile().fileName}#${declaration.name.text}`);
};

/**
 * Syntax kinds whose JSDoc is read for concept tags, so a tag in the wrong place can be reported.
 * @hime5 hime5.owners.annotatable-kinds
 */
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

/** Tells whether a node is a declaration that may carry a concept tag. */
const isAnnotatable = (node: Node): boolean => ANNOTATABLE_KINDS.has(node.kind);

/** Literal values of an object's properties, for a constant object that groups owned values. */
const objectValuesOf =
  (checker: Checker) =>
  (type: Type): Option.Option<readonly Value[]> =>
    literalValuesOf(
      pipe(
        checker.getPropertiesOfType(type),
        Arr.map((property) => checker.getTypeOfSymbol(property)),
      ),
    );

/**
 * Literal values a tagged constant holds, as a finite union or as the properties of an object, none
 * for a constant in a test file, which other code cannot derive from.
 */
const ownerValuesOf =
  (checker: Checker) =>
  (declaration: VariableDeclaration): Option.Option<readonly Value[]> => {
    if (TEST_FILE.test(declaration.getSourceFile().fileName)) {
      return Option.none();
    }
    const type = checker.getTypeAtLocation(declaration.name);
    return finiteValuesOf(checker)(type).pipe(Option.orElse(() => objectValuesOf(checker)(type)));
  };

/** Problem reported at a node whose concept tag is misplaced or incomplete. */
const annotationProblem = (message: string): ((node: Node) => Problem) =>
  problemAt({ rule: "owner-annotation", message });

/**
 * Scan result with no concepts, owners or problems, the base other results extend.
 * @hime5 hime5.owners.nothing-scanned
 */
const NOTHING_SCANNED: OwnerScan = { concepts: [], owners: [], problems: [] };

/** Scan result holding only one annotation problem. */
const failed = (problem: Problem): OwnerScan => ({ ...NOTHING_SCANNED, problems: [problem] });

/** Records a tagged constant as a concept with its location and package. */
const conceptOf =
  (project: Project) =>
  (node: VariableDeclaration, conceptId: string, key: string): Concept => ({
    conceptId,
    key,
    name: node.name.getText(),
    file: node.getSourceFile().fileName,
    line: lineOf(node),
    column: columnOf(node),
    packageName: project.packageName,
  });

/**
 * Turns one concept tag into a concept and, when it holds literal values, a value owner, or into a
 * problem when misplaced.
 */
const ownerOf =
  (project: Project) =>
  (annotated: Annotated): OwnerScan => {
    const { node, conceptId } = annotated;
    if (!isModuleConst(node)) {
      return failed(
        annotationProblem(`@${OWNER_TAG} registers a concept only on a module-scope const.`)(node),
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
            ownerValuesOf(project.checker)(node),
            Option.match({ onNone: () => [], onSome: (values) => [{ ...concept, values }] }),
          ),
          problems: [],
        };
      },
    });
  };

/** Every concept tag written on a declaration in a source file. */
const annotatedIn = (sourceFile: SourceFile): readonly Annotated[] =>
  pipe(
    descendantsOf(sourceFile),
    Arr.filter((node) => isAnnotatable(node)),
    Arr.flatMap((node) => annotationsOf(node)),
  );

/** Problem reported at where a concept is defined. */
const conceptProblem =
  (message: string) =>
  (concept: Concept): Problem => ({
    file: concept.file,
    line: concept.line,
    column: concept.column,
    rule: "owner-annotation",
    message,
  });

/** Reports each concept id that is defined again after its first definition. */
const conflictProblems = (concepts: readonly Concept[]): readonly Problem[] =>
  pipe(
    concepts,
    Arr.flatMap((concept, index) =>
      pipe(
        Arr.take(concepts, index),
        Arr.filter((other) => other.conceptId === concept.conceptId),
        Arr.take(FIRST_OWNER_COUNT),
        Arr.map(() =>
          conceptProblem(`The concept ${concept.conceptId} is already defined.`)(concept),
        ),
      ),
    ),
  );

/** Scans a project for its concepts, value owners and annotation problems. */
export const ownersIn = (project: Project): OwnerScan => {
  const results = pipe(
    project.sourceFiles,
    Arr.flatMap((sourceFile) =>
      pipe(
        annotatedIn(sourceFile),
        Arr.map((annotated) => ownerOf(project)(annotated)),
      ),
    ),
  );
  return {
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
  };
};

/** Tells whether two concepts come from the same declaration. */
const sameKey = (left: Concept, right: Concept): boolean => left.key === right.key;

/**
 * Merges the scans of several projects, counting shared declarations once and reporting duplicated
 * concept ids.
 */
export const combineOwnerScans = (scans: readonly OwnerScan[]): OwnerScan => {
  const concepts = Arr.dedupeWith(
    pipe(
      scans,
      Arr.flatMap((scan) => scan.concepts),
    ),
    sameKey,
  );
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

/**
 * Declarations in a project that define one of the given owners, so their own literals are not
 * reported.
 */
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
