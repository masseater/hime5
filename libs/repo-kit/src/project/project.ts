import { packageJsonAbove } from "@r_masseater/node-repo/kestrion/node";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";

import { API, getLeadingCommentRanges } from "#/compiler.ts";
import type { Checker, ParsedCommandLine, Program, SourceFile } from "#/compiler.ts";
import { dependencyEntries, readManifest, workspaceDependencies } from "#/package-dependencies.ts";
import type { Problem } from "#/problem.ts";
import { NODE_MODULES, RepositoryFiles } from "#/repository-files.ts";

import { libraryCache, libraryIndex } from "./library.ts";
import type { LibraryCache, LibraryIndex } from "./library.ts";
import { annotateResources } from "./telemetry.ts";

/** @hime5 repo-kit.project.project */
export interface Project {
  readonly packageName: Option.Option<string>;
  readonly workspaceDependencies: readonly string[];
  readonly program: Program;
  readonly checker: Checker;
  readonly sourceFiles: readonly SourceFile[];
  readonly library: LibraryIndex;
}

/** @hime5 repo-kit.project.source-check */
export type SourceCheck = (checker: Checker) => (sourceFile: SourceFile) => readonly Problem[];

/** @hime5 repo-kit.project.package-info */
interface PackageInfo {
  readonly directory: string;
  readonly name: Option.Option<string>;
  readonly workspaceDependencies: readonly string[];
}

/** @hime5 repo-kit.project.config-file */
const CONFIG_FILE = "tsconfig.json";

/** @hime5 repo-kit.project.config-pathspec */
const CONFIG_PATHSPEC = `:(glob)**/${CONFIG_FILE}`;

/** @hime5 repo-kit.project.hidden-prefix */
const HIDDEN_PREFIX = ".";

/** @hime5 repo-kit.project.skipped-directories */
const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set([NODE_MODULES, "dist", "coverage"]);

const isVisible = (file: string): boolean =>
  pipe(
    Str.split(file, "/"),
    Arr.every(
      (segment) => !Str.startsWith(HIDDEN_PREFIX)(segment) && !SKIPPED_DIRECTORIES.has(segment),
    ),
  );

export const listConfigFiles = (
  root: string,
): Effect.Effect<readonly string[], never, RepositoryFiles> =>
  Effect.gen(function* configFilesUnder() {
    const files = yield* RepositoryFiles;
    const listed = yield* files.matchingFiles(root, [CONFIG_PATHSPEC]);
    const visible = pipe(
      listed,
      Arr.filter(isVisible),
      Arr.map((file) => files.join(root, file)),
    );
    return Arr.sort(visible, Order.String);
  });

export const parseConfig =
  (api: API) =>
  (configPath: string): Option.Option<ParsedCommandLine> =>
    Option.some(api.parseConfigFile(configPath)).pipe(
      Option.filter((parsed) => Arr.isReadonlyArrayNonEmpty(parsed.fileNames)),
    );

/** @hime5 repo-kit.project.parent-segment */
const PARENT_SEGMENT = "..";

const nearestPackageDirectory = (
  directory: string,
  root: string,
): Effect.Effect<string, never, RepositoryFiles> =>
  Effect.gen(function* nearestPackage() {
    const files = yield* RepositoryFiles;
    return pipe(
      packageJsonAbove(directory),
      Option.map((manifest) => files.dirname(manifest)),
      Option.filter((found) => !Str.startsWith(PARENT_SEGMENT)(files.relative(root, found))),
      Option.getOrElse(() => root),
    );
  });

export const packageDirectoryOf =
  (root: string) =>
  (directory: string): Effect.Effect<string, never, RepositoryFiles> =>
    nearestPackageDirectory(directory, root);

const packageInfoOf = Effect.fn("packageInfoOf")(function* packageInfoOf(
  configPath: string,
  root: string,
) {
  const files = yield* RepositoryFiles;
  const directory = yield* nearestPackageDirectory(files.dirname(configPath), root);
  const manifest = yield* readManifest(directory);
  return {
    directory,
    name: manifest.pipe(Option.flatMap((found) => Option.fromUndefinedOr(found.name))),
    workspaceDependencies: manifest.pipe(
      Option.map(workspaceDependencies),
      Option.getOrElse(() => []),
    ),
  } satisfies PackageInfo;
});

/** @hime5 repo-kit.project.line-comment-prefix */
const LINE_COMMENT_PREFIX = "//";

/** @hime5 repo-kit.project.no-check-pragma */
const NO_CHECK_PRAGMA = "@ts-nocheck";

/** @hime5 repo-kit.project.file-start */
const FILE_START = 0;

const isNoCheckComment = (comment: string): boolean =>
  Str.startsWith(LINE_COMMENT_PREFIX)(comment) &&
  Str.startsWith(NO_CHECK_PRAGMA)(Str.trimStart(Str.slice(LINE_COMMENT_PREFIX.length)(comment)));

const skipsTypeChecking = (sourceFile: SourceFile): boolean =>
  pipe(
    getLeadingCommentRanges(sourceFile.text, FILE_START) ?? [],
    Arr.some((range) => isNoCheckComment(Str.slice(range.pos, range.end)(sourceFile.text))),
  );

const projectSourceFiles = (
  program: Project["program"],
  fileNames: readonly string[],
  generated: readonly string[],
): readonly SourceFile[] => {
  const projectFiles: ReadonlySet<string> = new Set(
    pipe(
      fileNames,
      Arr.filter((fileName) => !generated.includes(fileName)),
    ),
  );
  return pipe(
    program.getSourceFileNames(),
    Arr.filter((fileName) => projectFiles.has(fileName)),
    Arr.flatMap((fileName) =>
      Option.toArray(Option.fromUndefinedOr(program.getSourceFile(fileName))),
    ),
    Arr.filter((sourceFile) => !sourceFile.isDeclarationFile && !skipsTypeChecking(sourceFile)),
  );
};

const buildProject = Effect.fn("buildProject")(function* buildProject(
  { compiler: { api, libraries }, generated }: Workspace,
  parsed: ParsedCommandLine,
  info: PackageInfo,
) {
  const entries = yield* dependencyEntries(info.directory);
  const program = yield* Effect.sync(() =>
    api.createProgram(
      [
        ...parsed.fileNames,
        ...pipe(
          entries,
          Arr.map((entry) => entry.declarationsPath),
        ),
      ],
      { ...parsed.options, noEmit: true },
    ),
  ).pipe(Effect.withSpan("createProgram"));
  const { checker } = program.getProject();
  const computedLibrary = new Map<true, LibraryIndex>();
  return {
    packageName: info.name,
    workspaceDependencies: info.workspaceDependencies,
    program,
    checker,
    sourceFiles: projectSourceFiles(program, parsed.fileNames, generated),
    get library(): LibraryIndex {
      return Option.match(Option.fromUndefinedOr(computedLibrary.get(true)), {
        onSome: (index) => index,
        onNone: () => {
          const index = libraryIndex(libraries)(checker)(entries);
          computedLibrary.set(true, index);
          return index;
        },
      });
    },
  } satisfies Project;
});

/** @hime5 repo-kit.project.compiler */
export interface Compiler {
  readonly api: API;
  readonly libraries: LibraryCache;
}

/** @hime5 repo-kit.project.workspace */
export interface Workspace {
  readonly compiler: Compiler;
  readonly root: string;
  readonly generated: readonly string[];
}

/** @hime5 repo-kit.project.typescript-compiler */
export const typeScriptCompiler = Effect.acquireRelease(
  Effect.sync((): Compiler => ({
    api: new API({ collectTiming: true }),
    libraries: libraryCache(),
  })),
  ({ api }) =>
    Effect.sync(() => {
      api.close();
    }),
);

const loadProject = Effect.fn("loadProject")(function* loadProject(
  workspace: Workspace,
  configPath: string,
) {
  const { compiler, root } = workspace;
  const parsed = parseConfig(compiler.api)(configPath);
  if (Option.isNone(parsed)) {
    return Option.none<Project>();
  }
  const info = yield* packageInfoOf(configPath, root);
  const project = yield* buildProject(workspace, parsed.value, info);
  yield* Effect.annotateCurrentSpan({
    "msch.project.config": configPath,
    "msch.project.program_files": project.program.getSourceFileNames().length,
    "msch.project.source_files": project.sourceFiles.length,
  });
  yield* annotateResources(compiler.api);
  return Option.some(project);
});

const releaseProject = (project: Project): Effect.Effect<void> =>
  Effect.sync(() => {
    project.program.dispose();
  });

export const openWorkspace = Effect.fn("openWorkspace")(function* openWorkspace(root: string) {
  const files = yield* RepositoryFiles;
  const compiler = yield* typeScriptCompiler;
  const generated = yield* files.generatedFiles(root);
  const workspace: Workspace = { compiler, root, generated };
  const configPaths = yield* listConfigFiles(root);
  return { workspace, configPaths };
});

export const withProject =
  (workspace: Workspace) =>
  (configPath: string) =>
  <Value, Failure, Requirements>(
    work: (project: Project) => Effect.Effect<Value, Failure, Requirements>,
  ): Effect.Effect<Option.Option<Value>, Failure, Requirements | RepositoryFiles> =>
    Effect.acquireUseRelease(
      loadProject(workspace, configPath),
      (loaded) =>
        Option.match(loaded, {
          onNone: () => Effect.succeedNone,
          onSome: (project) => work(project).pipe(Effect.asSome),
        }),
      (loaded) => Option.match(loaded, { onNone: () => Effect.void, onSome: releaseProject }),
    );

export const mentions =
  (needle: string) =>
  ({ api }: Compiler) =>
  (configPath: string): Effect.Effect<boolean, never, RepositoryFiles> =>
    Effect.gen(function* mentionsNeedle() {
      const files = yield* RepositoryFiles;
      const fileNames = Option.match(parseConfig(api)(configPath), {
        onNone: (): readonly string[] => [],
        onSome: (parsed): readonly string[] => parsed.fileNames,
      });
      const texts = yield* Effect.forEach(fileNames, (fileName) => files.readFile(fileName), {
        concurrency: 1,
      });
      const includesNeedle = Str.includes(needle);
      return pipe(
        texts,
        Arr.some((text) => Option.exists(text, includesNeedle)),
      );
    });
