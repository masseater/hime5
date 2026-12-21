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
export { literalConstValuesOf } from "./const-values.ts";
export { isDerivedValueConst } from "./derived-consts.ts";
export { hasStringValue } from "./duplicates.ts";
export { overlapsOfCandidate } from "./distinct-candidates.ts";
export type { RawDistinctCandidate, ValueHolder } from "./distinct-candidates.ts";
export { projectFactsJson } from "./facts.ts";
export type { ProjectFacts } from "./facts.ts";
export { scanOwners } from "./owner-scan.ts";
export { combineOwnerScans } from "./owners.ts";
export type { Concept, Owner, OwnerScan } from "./owners.ts";
export { repositoryProblemsAt } from "./repository-problems.ts";
export type { RepositoryOptions } from "./repository-problems.ts";
export { ownersWithGlossary } from "./owned-literals.ts";
export { similarShapes } from "./similar-shapes.ts";
export { isDerivedType } from "./type-derivation.ts";
export { tagMissing } from "./tag-missing.ts";
export { formatTagMissing } from "./tag-missing-format.ts";
