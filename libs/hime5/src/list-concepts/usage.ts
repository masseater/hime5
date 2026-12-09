import {
  isArrayLiteralExpression,
  isCallExpression,
  isExportDeclaration,
  isIdentifier,
  isImportDeclaration,
  isInterfaceDeclaration,
  isTypeAliasDeclaration,
  isVariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import type { Checker, Identifier, Node, SourceFile } from "@r_masseater/repo-kit/compiler";
import type { Project } from "@r_masseater/repo-kit/project";
import { descendantsOf, isInsideAny, resolvedSymbol } from "@r_masseater/repo-kit/syntax";
import { finiteValuesOf, schemaTypeOf } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";

import type { ConceptUsage, UsageCounts } from "#/concept-report.ts";

import {
  conceptsReferencedIn,
  createLookupContext,
  directConceptsOfSymbol,
  ownDeclarationNodesIn,
} from "./lookup.ts";
import type { ConceptLookup, ConceptTarget, LookupContext } from "./lookup.ts";
import { isDeclarationNameNode, isInTypeOrImportPosition, typedSlotNodesIn } from "./positions.ts";

export type UsageScope = keyof UsageCounts;

export type UsageCategory = keyof ConceptUsage;

/** @hime5 hime5.list-usage.usage-hit */
export interface UsageHit {
  readonly conceptId: string;
  readonly category: UsageCategory;
  readonly scope: UsageScope;
  readonly siteKey: string;
}

/** @hime5 hime5.list-usage.file-usage-context */
interface FileUsageContext {
  readonly lookupContext: LookupContext;
  readonly usageFile: string;
  readonly usagePackage: string | null;
  readonly ownNodes: readonly Node[];
}

/** @hime5 hime5.list-usage.zero-counts */
const ZERO_COUNTS: UsageCounts = { sameFile: 0, samePackage: 0, otherWorkspaces: 0 };

/** @hime5 hime5.list-usage.zero-usage */
export const ZERO_USAGE: ConceptUsage = {
  derivedSites: ZERO_COUNTS,
  valueRefs: ZERO_COUNTS,
  typedSlots: ZERO_COUNTS,
};

/** @hime5 hime5.list-usage.count-step */
const COUNT_STEP = 1;

const classifyScope = (
  concept: ConceptTarget,
  usageFile: string,
  usagePackage: string | null,
): UsageScope => {
  if (usageFile === concept.file) {
    return "sameFile";
  }
  if (concept.package === usagePackage) {
    return "samePackage";
  }
  return "otherWorkspaces";
};

const isVariableInitializer = (node: Node): boolean =>
  isVariableDeclaration(node.parent) && node.parent.initializer === node;

const isDerivedValueExpression =
  (checker: Checker) =>
  (node: Node): boolean => {
    if (
      !isVariableInitializer(node) ||
      (!isCallExpression(node) && !isArrayLiteralExpression(node))
    ) {
      return false;
    }
    const type = checker.getTypeAtLocation(node);
    return (
      Option.isSome(schemaTypeOf(checker)(type)) || Option.isSome(finiteValuesOf(checker)(type))
    );
  };

const hitsForTargets = (
  context: FileUsageContext,
  targets: readonly ConceptTarget[],
  meta: { readonly category: UsageCategory; readonly pos: number },
): readonly UsageHit[] =>
  pipe(
    targets,
    Arr.map((concept) => ({
      conceptId: concept.conceptId,
      category: meta.category,
      scope: classifyScope(concept, context.usageFile, context.usagePackage),
      siteKey: `${meta.category}#${context.usageFile}#${String(meta.pos)}#${concept.conceptId}`,
    })),
  );

const derivedTypeHits = (context: FileUsageContext, node: Node): readonly UsageHit[] => {
  if (isTypeAliasDeclaration(node)) {
    const targets = conceptsReferencedIn(context.lookupContext, node.type, true);
    return hitsForTargets(context, targets, { category: "derivedSites", pos: node.pos });
  }
  if (isInterfaceDeclaration(node)) {
    const clauses = node.heritageClauses ?? [];
    const targets = pipe(
      clauses,
      Arr.flatMap((clause) => conceptsReferencedIn(context.lookupContext, clause, true)),
    );
    return hitsForTargets(context, targets, { category: "derivedSites", pos: node.pos });
  }
  return [];
};

const collectDerivedExpressions = (
  context: FileUsageContext,
  nodes: readonly Node[],
): { readonly hits: readonly UsageHit[]; readonly expressions: readonly Node[] } => {
  const hits: UsageHit[] = [];
  const expressions: Node[] = [];
  const candidates = pipe(
    nodes,
    Arr.filter(isDerivedValueExpression(context.lookupContext.checker)),
  );
  for (const node of candidates) {
    if (!isInsideAny(expressions)(node)) {
      const targets = conceptsReferencedIn(context.lookupContext, node, true);
      if (Arr.isReadonlyArrayNonEmpty(targets)) {
        expressions.push(node);
        hits.push(...hitsForTargets(context, targets, { category: "derivedSites", pos: node.pos }));
      }
    }
  }
  return { hits, expressions };
};

const collectDerivedUsage = (
  context: FileUsageContext,
  nodes: readonly Node[],
): { readonly hits: readonly UsageHit[]; readonly expressions: readonly Node[] } => {
  const typeHits = pipe(
    nodes,
    Arr.flatMap((node) => derivedTypeHits(context, node)),
  );
  const expr = collectDerivedExpressions(context, nodes);
  return { hits: [...typeHits, ...expr.hits], expressions: expr.expressions };
};

const collectTypedSlotHits = (
  context: FileUsageContext,
  sourceFile: SourceFile,
): readonly UsageHit[] =>
  pipe(
    typedSlotNodesIn(sourceFile),
    Arr.filter((slotType) => !isInsideAny(context.ownNodes)(slotType)),
    Arr.flatMap((slotType) => {
      const targets = conceptsReferencedIn(context.lookupContext, slotType, true);
      return hitsForTargets(context, targets, { category: "typedSlots", pos: slotType.pos });
    }),
  );

const collectValueRefHits = (
  context: FileUsageContext,
  nodes: readonly Node[],
  derivedExpressions: readonly Node[],
): readonly UsageHit[] => {
  const identifiers: readonly Identifier[] = pipe(
    nodes,
    Arr.filter(isIdentifier),
    Arr.filter(
      (node) =>
        !isInsideAny(derivedExpressions)(node) &&
        !isInTypeOrImportPosition(node) &&
        !isDeclarationNameNode(node),
    ),
  );
  if (!Arr.isReadonlyArrayNonEmpty(identifiers)) {
    return [];
  }
  const { checker } = context.lookupContext;
  const symbols = checker.getSymbolAtLocation(identifiers);
  return pipe(
    Arr.zip(identifiers, symbols),
    Arr.flatMap(([node, rawSymbol]) =>
      Option.fromUndefinedOr(rawSymbol).pipe(
        Option.map(resolvedSymbol(checker)),
        Option.map((symbol) => directConceptsOfSymbol(context.lookupContext, symbol)),
        Option.map((targets) =>
          hitsForTargets(context, targets, { category: "valueRefs", pos: node.pos }),
        ),
        Option.getOrElse((): readonly UsageHit[] => []),
      ),
    ),
  );
};

const collectFileUsage = (
  lookupContext: LookupContext,
  usagePackage: string | null,
  sourceFile: SourceFile,
): readonly UsageHit[] => {
  const usageFile = lookupContext.relative(sourceFile.fileName);
  const ownNodes = ownDeclarationNodesIn(sourceFile, usageFile, lookupContext.lookup);
  const context: FileUsageContext = { lookupContext, usageFile, usagePackage, ownNodes };
  const candidateNodes = pipe(
    descendantsOf(sourceFile),
    Arr.filter(
      (node) =>
        !isImportDeclaration(node) && !isExportDeclaration(node) && !isInsideAny(ownNodes)(node),
    ),
  );
  const derived = collectDerivedUsage(context, candidateNodes);
  return [
    ...derived.hits,
    ...collectTypedSlotHits(context, sourceFile),
    ...collectValueRefHits(context, candidateNodes, derived.expressions),
  ];
};

export const collectProjectUsage = (
  project: Project,
  lookup: ConceptLookup,
  relative: (file: string) => string,
): readonly UsageHit[] => {
  const usagePackage = Option.getOrNull(project.packageName);
  const lookupContext = createLookupContext(project.checker, lookup, relative);
  return pipe(
    project.sourceFiles,
    Arr.flatMap((sourceFile) => collectFileUsage(lookupContext, usagePackage, sourceFile)),
  );
};

const incrementUsage = (
  usage: ConceptUsage,
  category: UsageCategory,
  scope: UsageScope,
): ConceptUsage => ({
  ...usage,
  [category]: {
    ...usage[category],
    [scope]: usage[category][scope] + COUNT_STEP,
  },
});

export const aggregateUsageHits = (
  hits: readonly UsageHit[],
): ReadonlyMap<string, ConceptUsage> => {
  const seen = new Set<string>();
  const totals = new Map<string, ConceptUsage>();
  for (const hit of hits) {
    if (!seen.has(hit.siteKey)) {
      seen.add(hit.siteKey);
      const current = totals.get(hit.conceptId) ?? ZERO_USAGE;
      totals.set(hit.conceptId, incrementUsage(current, hit.category, hit.scope));
    }
  }
  return totals;
};
