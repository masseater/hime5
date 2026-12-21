import { isInterfaceDeclaration, isVariableDeclaration } from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Program,
  SourceFile,
  TypeAliasDeclaration,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import type { Project } from "@r_masseater/repo-kit/project";
import { columnOf, lineOf } from "@r_masseater/repo-kit/syntax";
import { isSubsetOf, sameValues } from "@r_masseater/repo-kit/values";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { ConceptKindSchema, isTestFilePath } from "#/concept-report.ts";
import type { ConceptKind } from "#/concept-report.ts";

import {
  DISTINCT_TAG,
  isEligibleTarget,
  moduleDeclarationsIn,
  OWNER_MARKER,
} from "./concept-tags.ts";
import type { ConceptTargetNode } from "./concept-tags.ts";
import {
  DISTINCT_MARKER,
  distinctSyntaxProblemsIn,
  rawDeclarationValuesOf,
  validConceptIdOf,
  validDistinctReasonOf,
} from "./distinct-tags.ts";

/** @hime5 hime5.distinct-candidates.value-holder */
export interface ValueHolder {
  readonly key: string;
  readonly conceptId: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly packageName: Option.Option<string>;
  readonly values: readonly Value[];
}

/** @hime5 hime5.distinct-candidates.raw-distinct-candidate */
export interface RawDistinctCandidate extends ValueHolder {
  readonly kind: ConceptKind;
  readonly start: number;
  readonly end: number;
  readonly reason: string;
}

/** @hime5 hime5.distinct-candidates.distinct-project-scan */
export interface DistinctProjectScan {
  readonly distinctCandidates: readonly RawDistinctCandidate[];
  readonly valueHolders: readonly ValueHolder[];
  readonly problems: readonly Problem[];
}

const declarationKindOf = (node: VariableDeclaration | TypeAliasDeclaration): ConceptKind => {
  if (isVariableDeclaration(node)) {
    return ConceptKindSchema.enums.const;
  }
  return ConceptKindSchema.enums.type;
};

const buildHolder = ({
  node,
  conceptId,
  values,
  packageName,
}: Readonly<{
  node: VariableDeclaration | TypeAliasDeclaration;
  conceptId: string;
  values: readonly Value[];
  packageName: Option.Option<string>;
}>): ValueHolder => {
  const file = node.getSourceFile().fileName;
  const name = node.name.getText();
  return {
    key: `${file}#${name}`,
    conceptId,
    name,
    file,
    line: lineOf(node),
    column: columnOf(node),
    packageName,
    values,
  };
};

const candidateAt =
  (checker: Checker, program: Program, packageName: Option.Option<string>) =>
  (node: ConceptTargetNode): Option.Option<RawDistinctCandidate> => {
    if (isInterfaceDeclaration(node)) {
      return Option.none();
    }
    const reason = validDistinctReasonOf(node);
    if (Option.isNone(reason) || !isEligibleTarget(checker, program)(node)) {
      return Option.none();
    }
    return Option.all([
      validConceptIdOf(node),
      rawDeclarationValuesOf(checker, program)(node),
    ]).pipe(
      Option.map(([conceptId, values]) => ({
        ...buildHolder({ node, conceptId, values, packageName }),
        kind: declarationKindOf(node),
        start: node.getStart(node.getSourceFile()),
        end: node.getEnd(),
        reason: reason.value,
      })),
    );
  };

const rawDistinctCandidatesIn =
  (checker: Checker, program: Program, packageName: Option.Option<string>) =>
  (sourceFile: SourceFile): readonly RawDistinctCandidate[] => {
    if (!Str.includes(DISTINCT_MARKER)(sourceFile.text)) {
      return [];
    }
    const toCandidate = candidateAt(checker, program, packageName);
    const mapped = pipe(moduleDeclarationsIn(sourceFile), Arr.map(toCandidate));
    return Arr.getSomes(mapped);
  };

const holderAt =
  (checker: Checker, program: Program, packageName: Option.Option<string>) =>
  (node: ConceptTargetNode): Option.Option<ValueHolder> => {
    if (isInterfaceDeclaration(node)) {
      return Option.none();
    }
    const conceptId = validConceptIdOf(node);
    if (Option.isNone(conceptId) || !isEligibleTarget(checker, program)(node)) {
      return Option.none();
    }
    return rawDeclarationValuesOf(
      checker,
      program,
    )(node).pipe(
      Option.map((values) =>
        buildHolder({ node, conceptId: conceptId.value, values, packageName }),
      ),
    );
  };

const rawValueHoldersIn =
  (checker: Checker, program: Program, packageName: Option.Option<string>) =>
  (sourceFile: SourceFile): readonly ValueHolder[] => {
    if (!Str.includes(OWNER_MARKER)(sourceFile.text)) {
      return [];
    }
    const toHolder = holderAt(checker, program, packageName);
    const mapped = pipe(moduleDeclarationsIn(sourceFile), Arr.map(toHolder));
    return Arr.getSomes(mapped);
  };

export const distinctProjectScanIn = (project: Project): DistinctProjectScan => {
  const productionFiles = pipe(
    project.sourceFiles,
    Arr.filter((sourceFile) => !isTestFilePath(sourceFile.fileName)),
  );
  return {
    distinctCandidates: pipe(
      project.sourceFiles,
      Arr.flatMap(rawDistinctCandidatesIn(project.checker, project.program, project.packageName)),
    ),
    valueHolders: pipe(
      productionFiles,
      Arr.flatMap(rawValueHoldersIn(project.checker, project.program, project.packageName)),
    ),
    problems: pipe(
      project.sourceFiles,
      Arr.flatMap(distinctSyntaxProblemsIn(project.checker, project.program)),
    ),
  };
};

export const overlapsOfCandidate = (
  candidate: RawDistinctCandidate,
  holders: readonly ValueHolder[],
): readonly ValueHolder[] =>
  pipe(
    holders,
    Arr.filter(
      (holder) =>
        holder.key !== candidate.key &&
        (sameValues(candidate.values, holder.values) ||
          isSubsetOf(candidate.values, holder.values) ||
          isSubsetOf(holder.values, candidate.values)),
    ),
  );

export const unusedDistinctProblems = (
  candidates: readonly RawDistinctCandidate[],
  holders: readonly ValueHolder[],
): readonly Problem[] =>
  pipe(
    candidates,
    Arr.filter((candidate) => Arr.isReadonlyArrayEmpty(overlapsOfCandidate(candidate, holders))),
    Arr.map((candidate) =>
      problemAtPosition("owner-annotation")(
        candidate.file,
        { line: candidate.line, column: candidate.column },
        `@${DISTINCT_TAG} is unnecessary on ${candidate.name} because its values do not overlap any other owner.`,
      ),
    ),
  );
