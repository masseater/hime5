import {
  isExportDeclaration,
  isIdentifier,
  isVariableDeclaration,
  isVariableStatement,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type {
  Declaration,
  Node,
  SourceFile,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import { problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import type { Project } from "@r_masseater/repo-kit/project";
import { columnOf, descendantsOf, lineOf, uniqueByKey } from "@r_masseater/repo-kit/syntax";
import type { Value } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isNamedExports } from "tsrs/ast/is";

import { annotationsOf, isModuleConst, isModuleType, OWNER_TAG } from "./concept-tags.ts";
import type { Annotated, ConceptTargetNode } from "./concept-tags.ts";
import { declarationLiteralEntriesOf } from "./const-values.ts";
import type { ValueEntry } from "./const-values.ts";
import { derivationSourcesOf } from "./derivation.ts";
import { unusedDistinctProblems } from "./distinct-candidates.ts";
import type { RawDistinctCandidate, ValueHolder } from "./distinct-candidates.ts";
import {
  ANNOTATABLE_KINDS,
  constLiteralValuesOf,
  constOwnerValuesOf,
  isDerivedConceptTarget,
  validDistinctReasonOf,
} from "./distinct-tags.ts";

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
  readonly distinctReason?: string;
  readonly derivedFrom?: readonly string[];
}

/** @hime5 hime5.owners.literal-constant */
export interface LiteralConstant extends Concept {
  readonly values: readonly Value[];
  readonly exported: boolean;
  readonly entries: readonly ValueEntry[];
}

/** @hime5 hime5.owners.owner-scan */
export interface OwnerScan {
  readonly concepts: readonly Concept[];
  readonly owners: readonly Owner[];
  readonly constants: readonly LiteralConstant[];
  readonly distinctCandidates: readonly RawDistinctCandidate[];
  readonly valueHolders: readonly ValueHolder[];
  readonly problems: readonly Problem[];
}

export const hasOwnerTag = (text: string): boolean => Str.includes(`@${OWNER_TAG}`)(text);

export const ownerKeyOf = (declaration: Declaration): Option.Option<string> => {
  if (!isVariableDeclaration(declaration) || !isIdentifier(declaration.name)) {
    return Option.none();
  }
  return Option.some(`${declaration.getSourceFile().fileName}#${declaration.name.text}`);
};

const annotationProblem = (message: string): ((node: Node) => Problem) =>
  problemAt({ rule: "owner-annotation", message });

/** @hime5 hime5.owners.nothing-scanned */
export const NOTHING_SCANNED: OwnerScan = {
  concepts: [],
  owners: [],
  constants: [],
  distinctCandidates: [],
  valueHolders: [],
  problems: [],
};

const failed = (problem: Problem): OwnerScan => ({ ...NOTHING_SCANNED, problems: [problem] });

const conceptOf =
  (project: Project) =>
  (node: ConceptTargetNode, conceptId: string, key: string): Concept => ({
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
  (node: ConceptTargetNode, conceptId: string): OwnerScan => {
    if (isDerivedConceptTarget(project.checker, project.program)(node)) {
      return NOTHING_SCANNED;
    }
    if (conceptId === "") {
      return failed(annotationProblem(`@${OWNER_TAG} needs a concept id.`)(node));
    }
    const key = `${node.getSourceFile().fileName}#${node.name.getText()}`;
    return { ...NOTHING_SCANNED, concepts: [conceptOf(project)(node, conceptId, key)] };
  };

export const isExportedConst = (declaration: VariableDeclaration): boolean => {
  const { name } = declaration;
  const statement = declaration.parent.parent;
  const modifiers = isVariableStatement(statement)
    ? Arr.fromIterable(statement.modifiers ?? [])
    : [];
  return (
    pipe(
      modifiers,
      Arr.some((modifier) => modifier.kind === SyntaxKind.ExportKeyword),
    ) ||
    (isIdentifier(name) &&
      pipe(
        Arr.fromIterable(declaration.getSourceFile().statements),
        Arr.filter(isExportDeclaration),
        Arr.flatMap((statement) =>
          Option.fromUndefinedOr(statement.exportClause).pipe(
            Option.filter(isNamedExports),
            Option.map((clause) => Arr.fromIterable(clause.elements)),
            Option.getOrElse((): readonly never[] => []),
          ),
        ),
        Arr.some((specifier) => (specifier.propertyName ?? specifier.name).text === name.text),
      ))
  );
};

const literalConstantsOf =
  (project: Project) =>
  (node: VariableDeclaration, concept: Concept): readonly LiteralConstant[] =>
    pipe(
      constLiteralValuesOf(project.checker, project.program)(node),
      Option.map((values): LiteralConstant => ({
        ...concept,
        values,
        exported: isExportedConst(node),
        entries: declarationLiteralEntriesOf(project.checker)(node),
      })),
      Option.toArray,
    );

const withDistinctReason = (owner: Owner, reason: Option.Option<string>): Owner =>
  Option.match(reason, {
    onNone: () => owner,
    onSome: (distinctReason) => ({ ...owner, distinctReason }),
  });

const withDerivedFrom = (owner: Owner, derivedFrom: readonly string[]): Owner => {
  if (Arr.isReadonlyArrayEmpty(derivedFrom)) {
    return owner;
  }
  return { ...owner, derivedFrom };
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
    if (isDerivedConceptTarget(project.checker, project.program)(node)) {
      return NOTHING_SCANNED;
    }
    if (conceptId === "") {
      return failed(annotationProblem(`@${OWNER_TAG} needs a concept id.`)(node));
    }
    return Option.match(ownerKeyOf(node), {
      onNone: () => NOTHING_SCANNED,
      onSome: (key) => {
        const concept = conceptOf(project)(node, conceptId, key);
        const reason = validDistinctReasonOf(node);
        return {
          ...NOTHING_SCANNED,
          concepts: [concept],
          constants: literalConstantsOf(project)(node, concept),
          owners: Option.match(constOwnerValuesOf(project.checker, project.program)(node), {
            onNone: () => [],
            onSome: (values) => [
              withDerivedFrom(
                withDistinctReason({ ...concept, values }, reason),
                derivationSourcesOf(project.checker)(node),
              ),
            ],
          }),
        };
      },
    });
  };

const annotatedIn = (sourceFile: SourceFile): readonly Annotated[] =>
  pipe(
    descendantsOf(sourceFile),
    Arr.filter((node) => ANNOTATABLE_KINDS.has(node.kind)),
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

const isPublishedCopyOf =
  (concept: Concept) =>
  (other: Concept): boolean =>
    other.upstream === true &&
    Option.exists(concept.packageName, (name) => Option.contains(other.packageName, name));

const conflictProblemOf =
  (sameIds: ReadonlyMap<string, readonly Concept[]>) =>
  (concept: Concept): readonly Problem[] => {
    const conflicting = pipe(
      Option.fromUndefinedOr(sameIds.get(concept.conceptId)),
      Option.getOrElse((): readonly Concept[] => []),
      Arr.takeWhile((other) => other !== concept),
      Arr.some((other) => !isPublishedCopyOf(concept)(other)),
    );
    if (concept.upstream === true || !conflicting) {
      return [];
    }
    return [conceptProblem(`The concept ${concept.conceptId} is already defined.`)(concept)];
  };

const conflictProblems = (concepts: readonly Concept[]): readonly Problem[] => {
  const byId = new Map<string, Concept[]>();
  for (const concept of concepts) {
    byId.getOrInsert(concept.conceptId, []).push(concept);
  }
  return pipe(concepts, Arr.flatMap(conflictProblemOf(byId)));
};

export const mergeScans = (results: readonly OwnerScan[]): OwnerScan => ({
  concepts: pipe(
    results,
    Arr.flatMap((result) => result.concepts),
  ),
  owners: pipe(
    results,
    Arr.flatMap((result) => result.owners),
  ),
  constants: pipe(
    results,
    Arr.flatMap((result) => result.constants),
  ),
  distinctCandidates: pipe(
    results,
    Arr.flatMap((result) => result.distinctCandidates),
  ),
  valueHolders: pipe(
    results,
    Arr.flatMap((result) => result.valueHolders),
  ),
  problems: pipe(
    results,
    Arr.flatMap((result) => result.problems),
  ),
});

export const ownerScansIn =
  (project: Project) =>
  (sourceFile: SourceFile): readonly OwnerScan[] =>
    pipe(annotatedIn(sourceFile), Arr.map(ownerOf(project)));

export const localOwnersIn =
  (project: Project) =>
  (sourceFile: SourceFile): readonly Owner[] => {
    if (!hasOwnerTag(sourceFile.text)) {
      return [];
    }
    return pipe(
      ownerScansIn(project)(sourceFile),
      Arr.flatMap((scan) => scan.owners),
    );
  };

const dedupeByKey = <Item extends { readonly key: string }>(
  items: readonly Item[],
): readonly Item[] => uniqueByKey((item: Item) => item.key)(items);

const ownerToHolder = (owner: Owner): ValueHolder => ({
  key: owner.key,
  conceptId: owner.conceptId,
  name: owner.name,
  file: owner.file,
  line: owner.line,
  column: owner.column,
  packageName: owner.packageName,
  values: owner.values,
});

const orderConcepts = (allConcepts: readonly Concept[]): readonly Concept[] => [
  ...pipe(
    allConcepts,
    Arr.filter((concept) => concept.upstream === true),
  ),
  ...pipe(
    allConcepts,
    Arr.filter((concept) => concept.upstream !== true),
  ),
];

export const combineOwnerScans = (scans: readonly OwnerScan[]): OwnerScan => {
  const merged = mergeScans(scans);
  const concepts = orderConcepts(dedupeByKey(merged.concepts));
  const owners = dedupeByKey(merged.owners);
  const distinctCandidates = dedupeByKey(merged.distinctCandidates);
  const valueHolders = dedupeByKey([
    ...pipe(owners, Arr.map(ownerToHolder)),
    ...merged.valueHolders,
  ]);
  const problems = [
    ...merged.problems,
    ...conflictProblems(concepts),
    ...unusedDistinctProblems(distinctCandidates, valueHolders),
  ];
  const constants = dedupeByKey(merged.constants);
  return { concepts, owners, constants, distinctCandidates, valueHolders, problems };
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
          Arr.filter(isVariableDeclaration),
          Arr.filter((declaration) =>
            Option.exists(ownerKeyOf(declaration), (key) => keys.has(key)),
          ),
        ),
      ),
    );
  };
