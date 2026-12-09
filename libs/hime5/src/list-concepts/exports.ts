import {
  ROOT_SUBPATH,
  SUBPATH_PREFIX,
  exportEntriesOf,
  targetsIn,
} from "@r_masseater/node-repo/kestrion";
import { getNameOfDeclaration } from "@r_masseater/repo-kit/compiler";
import type { Checker, Declaration } from "@r_masseater/repo-kit/compiler";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { packageDirectoryOf } from "@r_masseater/repo-kit/project";
import type { Project } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { declarationsOf, resolvedSymbol } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Effect, Option, Order, Predicate, String as Str, pipe } from "effect";

import { declarationPosKey, symbolConceptKey } from "./tags.ts";

/** @hime5 hime5.list-exports.wildcard */
const WILDCARD = "*";

/** @hime5 hime5.list-exports.package-json-subpath */
const PACKAGE_JSON_SUBPATH = "./package.json";

/** @hime5 hime5.list-exports.export-index */
export interface ExportIndex {
  readonly byDeclarationKey: ReadonlyMap<string, readonly string[]>;
  readonly bySymbolKey: ReadonlyMap<string, readonly string[]>;
}

/** @hime5 hime5.list-exports.export-record */
interface ExportRecord {
  readonly declarationKey: string;
  readonly symbolKey: Option.Option<string>;
  readonly subpath: string;
}

const isPublicSubpath = ([subpath]: readonly [string, unknown]): boolean =>
  (subpath === ROOT_SUBPATH || Str.startsWith(SUBPATH_PREFIX)(subpath)) &&
  !Str.includes(WILDCARD)(subpath) &&
  subpath !== PACKAGE_JSON_SUBPATH;

const recordForDeclaration =
  (relative: (file: string) => string, subpath: string) =>
  (declaration: Declaration): ExportRecord => {
    const relFile = relative(declaration.getSourceFile().fileName);
    const symbolKey = Option.fromUndefinedOr(getNameOfDeclaration(declaration)).pipe(
      Option.map((nameNode) => symbolConceptKey(relFile, nameNode.getText())),
    );
    return {
      declarationKey: declarationPosKey(relFile, declaration.pos),
      symbolKey,
      subpath,
    };
  };

const entryRecordsOf = (
  checker: Checker,
  relative: (file: string) => string,
  entry: { readonly file: string; readonly subpath: string },
): readonly ExportRecord[] => {
  const moduleSymbol = Option.fromUndefinedOr(checker.getSymbolOfSourceFile(entry.file));
  if (Option.isNone(moduleSymbol)) {
    return [];
  }
  const toRecord = recordForDeclaration(relative, entry.subpath);
  return pipe(
    checker.getExportsOfModule(moduleSymbol.value),
    Arr.flatMap((exported) => [
      ...declarationsOf(resolvedSymbol(checker)(exported)),
      ...declarationsOf(exported),
    ]),
    Arr.map(toRecord),
  );
};

const groupSubpaths = (
  pairs: readonly (readonly [string, string])[],
): ReadonlyMap<string, readonly string[]> => {
  const groups = new Map<string, Set<string>>();
  for (const [key, subpath] of pairs) {
    Option.match(Option.fromUndefinedOr(groups.get(key)), {
      onNone: () => {
        groups.set(key, new Set([subpath]));
      },
      onSome: (existing) => {
        existing.add(subpath);
      },
    });
  }
  return new Map(
    pipe(
      [...groups.entries()],
      Arr.map(([key, values]) => [key, Arr.sort([...values], Order.String)] as const),
    ),
  );
};

const collectTargetRecords = Effect.fn("collectTargetRecords")(function* collectTargetRecords(
  project: Project,
  context: { readonly root: string; readonly packageDir: string },
  target: readonly [string, string],
) {
  const [subpath, candidate] = target;
  const files = yield* RepositoryFiles;
  const joined = files.join(context.packageDir, candidate);
  const resolvedPath = yield* files.realPath(joined);
  const matched = Option.fromUndefinedOr(project.program.getSourceFile(resolvedPath)).pipe(
    Option.orElse(() => Option.fromUndefinedOr(project.program.getSourceFile(joined))),
  );
  return Option.match(matched, {
    onNone: (): readonly ExportRecord[] => [],
    onSome: (sourceFile) =>
      entryRecordsOf(project.checker, (file) => files.relative(context.root, file), {
        file: sourceFile.fileName,
        subpath,
      }),
  });
});

const buildExportIndex = (records: readonly ExportRecord[]): ExportIndex => {
  const declPairs = pipe(
    records,
    Arr.map((record) => [record.declarationKey, record.subpath] as const),
  );
  const symPairs = Arr.getSomes(
    pipe(
      records,
      Arr.map((record) =>
        record.symbolKey.pipe(Option.map((key) => [key, record.subpath] as const)),
      ),
    ),
  );
  return {
    byDeclarationKey: groupSubpaths(declPairs),
    bySymbolKey: groupSubpaths(symPairs),
  };
};

export const exportIndexForProject = Effect.fn("exportIndexForProject")(
  function* exportIndexForProject(root: string, configPath: string, project: Project) {
    const files = yield* RepositoryFiles;
    const packageDir = yield* packageDirectoryOf(root)(files.dirname(configPath));
    const manifest = yield* readManifest(packageDir);
    if (Option.isNone(manifest) || !Predicate.isNotNullish(manifest.value.exports)) {
      return buildExportIndex([]);
    }
    const targets = pipe(
      exportEntriesOf(manifest.value.exports),
      Arr.filter(isPublicSubpath),
      Arr.flatMap(([subpath, target]) =>
        pipe(
          targetsIn(target),
          Arr.map((candidate) => [subpath, candidate] as const),
        ),
      ),
    );
    const nested = yield* Effect.forEach(
      targets,
      (target) => collectTargetRecords(project, { root, packageDir }, target),
      { concurrency: 1 },
    );
    return buildExportIndex(Arr.flatten(nested));
  },
);

export const mergeExportPaths = (
  existing: readonly string[],
  added: readonly string[],
): readonly string[] => Arr.sort(Arr.dedupe([...existing, ...added]), Order.String);
