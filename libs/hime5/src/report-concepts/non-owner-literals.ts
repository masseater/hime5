import type { Checker, Expression, Node, SourceFile } from "@r_masseater/repo-kit/compiler";
import { withProject } from "@r_masseater/repo-kit/project";
import type { Project, Workspace } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { columnOf, descendantsOf, isInsideAny, lineOf } from "@r_masseater/repo-kit/syntax";
import { valueKey } from "@r_masseater/repo-kit/values";
import { Array as Arr, Effect, Option, Order, pipe } from "effect";
import { isExpression } from "tsrs/ast/is";

import {
  expectedContextOf,
  expectedOwnerMatchOf,
  isModuleSpecifier,
  isValuePosition,
  isVisibleOwnerTo,
  literalValueAt,
  ownerDeclarationsIn,
} from "#/check-concepts/index.ts";
import type {
  Owner,
  OwnerLookupContext,
  OwnerScan,
  RawDistinctCandidate,
} from "#/check-concepts/index.ts";
import { isTestFilePath } from "#/concept-report.ts";
import type { ClusterConcept } from "#/concept-report.ts";

import type { NonOwnerLiteralSite } from "./schema.ts";

/** @hime5 hime5.non-owner-literals.file-scan-context */
interface FileLiteralContext {
  readonly lookup: OwnerLookupContext;
  readonly ownersByValue: ReadonlyMap<string, readonly Owner[]>;
  readonly excluded: readonly Node[];
  readonly distinctRanges: readonly RawDistinctCandidate[];
  readonly relative: (file: string) => string;
}

const byConceptId = Order.mapInput(Order.String, (item: ClusterConcept) => item.conceptId);

const literalSiteOrder = Order.combineAll([
  Order.mapInput(Order.String, (site: NonOwnerLiteralSite) => site.file),
  Order.mapInput(Order.Number, (site: NonOwnerLiteralSite) => site.line),
  Order.mapInput(Order.Number, (site: NonOwnerLiteralSite) => site.column),
]);

const ownerToClusterConcept =
  (relative: (file: string) => string) =>
  (owner: Owner): ClusterConcept => ({
    conceptId: owner.conceptId,
    name: owner.name,
    package: Option.getOrNull(owner.packageName),
    location: `${relative(owner.file)}:${String(owner.line)}:${String(owner.column)}`,
  });

const indexOwnersByValue = (owners: readonly Owner[]): ReadonlyMap<string, readonly Owner[]> => {
  const map = new Map<string, Owner[]>();
  for (const owner of owners) {
    for (const value of owner.values) {
      const bucket = map.getOrInsertComputed(valueKey(value), (): Owner[] => []);
      bucket.push(owner);
    }
  }
  return map;
};

const expectedTypeNameOf = (checker: Checker, expression: Expression): string =>
  Option.match(expectedContextOf(checker)(expression), {
    onNone: () =>
      checker.typeToString(checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(expression))),
    onSome: ({ type }) => checker.typeToString(type),
  });

const isInsideDistinctRange =
  (ranges: readonly RawDistinctCandidate[]) =>
  (node: Node): boolean => {
    const sourceFile = node.getSourceFile();
    const start = node.getStart(sourceFile);
    const end = node.getEnd();
    return pipe(
      ranges,
      Arr.some(
        (range) => range.file === sourceFile.fileName && range.start <= start && end <= range.end,
      ),
    );
  };

const siteAtExpression =
  (fileContext: FileLiteralContext, file: string) =>
  (expression: Expression): Option.Option<NonOwnerLiteralSite> => {
    const literal = literalValueAt(expression);
    if (Option.isNone(literal)) {
      return Option.none();
    }
    const matchingOwners = fileContext.ownersByValue.get(valueKey(literal.value)) ?? [];
    if (
      Arr.isReadonlyArrayEmpty(matchingOwners) ||
      Option.isSome(expectedOwnerMatchOf(fileContext.lookup)(expression))
    ) {
      return Option.none();
    }
    const line = lineOf(expression);
    const column = columnOf(expression);
    const mappedOwners = pipe(matchingOwners, Arr.map(ownerToClusterConcept(fileContext.relative)));
    return Option.some({
      file,
      line,
      column,
      location: `${file}:${String(line)}:${String(column)}`,
      value: literal.value,
      expectedType: expectedTypeNameOf(fileContext.lookup.checker, expression),
      owners: Arr.sort(mappedOwners, byConceptId),
    });
  };

const nonOwnerLiteralsInFile =
  (fileContext: FileLiteralContext) =>
  (sourceFile: SourceFile): readonly NonOwnerLiteralSite[] => {
    const file = fileContext.relative(sourceFile.fileName);
    const fileRanges = pipe(
      fileContext.distinctRanges,
      Arr.filter((candidate) => candidate.file === sourceFile.fileName),
    );
    const toSite = siteAtExpression(fileContext, file);
    const mapped = pipe(
      descendantsOf(sourceFile),
      Arr.filter(isExpression),
      Arr.filter((node) => isValuePosition(node) && !isModuleSpecifier(node)),
      Arr.filter(
        (node) =>
          !isInsideAny(fileContext.excluded)(node) && !isInsideDistinctRange(fileRanges)(node),
      ),
      Arr.map(toSite),
    );
    return Arr.getSomes(mapped);
  };

const nonOwnerLiteralsInProject = (
  project: Project,
  ownerScan: OwnerScan,
  relative: (file: string) => string,
): readonly NonOwnerLiteralSite[] => {
  const visibleOwners = pipe(ownerScan.owners, Arr.filter(isVisibleOwnerTo(project)));
  if (Arr.isReadonlyArrayEmpty(visibleOwners)) {
    return [];
  }
  const fileContext: FileLiteralContext = {
    lookup: { checker: project.checker, owners: visibleOwners },
    ownersByValue: indexOwnersByValue(visibleOwners),
    excluded: ownerDeclarationsIn(ownerScan.owners)(project),
    distinctRanges: ownerScan.distinctCandidates,
    relative,
  };
  return pipe(
    project.sourceFiles,
    Arr.filter((sourceFile) => !isTestFilePath(sourceFile.fileName)),
    Arr.flatMap(nonOwnerLiteralsInFile(fileContext)),
  );
};

export const collectNonOwnerLiterals = Effect.fn("collectNonOwnerLiterals")(
  function* collectNonOwnerLiterals(
    workspace: Workspace,
    configPaths: readonly string[],
    ownerScan: OwnerScan,
  ) {
    const files = yield* RepositoryFiles;
    const relative = (file: string): string => files.relative(workspace.root, file);
    const perProject = yield* Effect.forEach(
      configPaths,
      (configPath) =>
        withProject(workspace)(configPath)((project) =>
          Effect.sync(() => nonOwnerLiteralsInProject(project, ownerScan, relative)),
        ),
      { concurrency: 1 },
    );
    const deduped = Arr.dedupeWith(
      Arr.flatten(Arr.getSomes(perProject)),
      (left, right) =>
        left.location === right.location && valueKey(left.value) === valueKey(right.value),
    );
    return Arr.sort(deduped, literalSiteOrder);
  },
);
