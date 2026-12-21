export { checkRepository, projectFactsAt } from "./check.ts";
export { projectFactsInParallel } from "./incremental.ts";
export { FACTS_COMMAND } from "./parallel.ts";
export { recordProjectFacts } from "./record.ts";
export {
  annotationsOf,
  moduleDeclarationsIn,
  openConceptWorkspace,
  OWNER_MARKER,
} from "./concept-tags.ts";
export {
  declarationLiteralEntriesOf,
  declaredConstValuesOf,
  literalConstValuesOf,
  literalValueAt,
} from "./const-values.ts";
export type { ValueEntry } from "./const-values.ts";
export { isDerivedValueConst } from "./derived-consts.ts";
export { hasStringValue } from "./duplicates.ts";
export { overlapsOfCandidate } from "./distinct-candidates.ts";
export type { RawDistinctCandidate, ValueHolder } from "./distinct-candidates.ts";
export { projectFactsJson } from "./facts.ts";
export type { ProjectFacts } from "./facts.ts";
export { isModuleSpecifier } from "./free-literals.ts";
export { ownerLookupOf } from "./lookup-context.ts";
export { expectedOwnerMatchOf } from "./owner-lookup.ts";
export type { OwnerLookupContext } from "./owner-lookup.ts";
export { scanOwners } from "./owner-scan.ts";
export { combineOwnerScans, ownerDeclarationsIn } from "./owners.ts";
export type { Concept, LiteralConstant, Owner, OwnerScan } from "./owners.ts";
export { repositoryProblemsAt } from "./repository-problems.ts";
export type { RepositoryOptions } from "./repository-problems.ts";
export { ownersWithGlossary } from "./owned-literals.ts";
export { similarShapes } from "./similar-shapes.ts";
export { expectedContextOf, isValuePosition } from "./slots.ts";
export { isDerivedType } from "./type-derivation.ts";
export { tagMissing } from "./tag-missing.ts";
export { formatTagMissing } from "./tag-missing-format.ts";
