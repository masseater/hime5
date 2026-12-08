import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";

import { API, getLeadingCommentRanges } from "#/compiler.ts";
import type { Checker, ParsedCommandLine, Program, SourceFile } from "#/compiler.ts";
import { dependencyEntries, readManifest, workspaceDependencies } from "#/package-dependencies.ts";
import type { Problem } from "#/problem.ts";
import { NODE_MODULES, RepositoryFiles } from "#/repository-files.ts";

import { libraryCache, libraryIndex } from "./library.ts";
import type { LibraryCache, LibraryIndex } from "./library.ts";
import { annotateResources } from "./telemetry.ts";

/** A loaded TypeScript project with its program, checker, own source files and dependency index. */
export interface Project {
  readonly packageName: Option.Option<string>;
  readonly workspaceDependencies: readonly string[];
  readonly program: Program;
  readonly checker: Checker;
  readonly sourceFiles: readonly SourceFile[];
  readonly library: LibraryIndex;
}

/** A check that reads one source file with the type checker and reports findings. */
export type SourceCheck = (checker: Checker) => (sourceFile: SourceFile) => readonly Problem[];

/** The package a tsconfig belongs to: its directory, name and workspace dependencies. */
interface PackageInfo {
  readonly directory: string;
  readonly name: Option.Option<string>;
  readonly workspaceDependencies: readonly string[];
}

/**
 * Config file that marks a TypeScript project.
 * @hime5 repo-kit.project.config-file
 */
const CONFIG_FILE = "tsconfig.json";

/**
 * Selects every TypeScript project config in the repository.
 * @hime5 repo-kit.project.config-pathspec
 */
const CONFIG_PATHSPEC = `:(glob)**/${CONFIG_FILE}`;

/**
 * Starts the names of hidden directories, whose projects are not checked.
 * @hime5 repo-kit.project.hidden-prefix
 */
const HIDDEN_PREFIX = ".";

/**
 * Directories that hold installed or generated code, whose projects are not checked.
 * @hime5 repo-kit.project.skipped-directories
 */
const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set([NODE_MODULES, "dist", "coverage"]);

/** Tells whether a path avoids hidden, installed and generated directories. */
const isVisible = (file: string): boolean =>
  pipe(
    Str.split(file, "/"),
    Arr.every(
      (segment) => !Str.startsWith(HIDDEN_PREFIX)(segment) && !SKIPPED_DIRECTORIES.has(segment),
    ),
  );

/** Lists the TypeScript projects of a repository that the checks read. */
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

/** Reads a tsconfig, keeping it only when it includes some files. */
export const parseConfig =
  (api: API) =>
  (configPath: string): Option.Option<ParsedCommandLine> =>
    Option.some(api.parseConfigFile(configPath)).pipe(
      Option.filter((parsed) => Arr.isReadonlyArrayNonEmpty(parsed.fileNames)),
    );

/** Walks up from a directory to the closest package, stopping at the repository root. */
const nearestPackageDirectory = (
  directory: string,
  root: string,
): Effect.Effect<string, never, RepositoryFiles> =>
  Effect.gen(function* nearestPackage() {
    const files = yield* RepositoryFiles;
    const hasManifest = yield* files.exists(files.join(directory, PACKAGE_JSON_FILE));
    const parent = files.dirname(directory);
    if (hasManifest || directory === root || parent === directory) {
      return directory;
    }
    return yield* nearestPackageDirectory(parent, root);
  });

/** Finds the package directory a path belongs to within a repository. */
export const packageDirectoryOf =
  (root: string) =>
  (directory: string): Effect.Effect<string, never, RepositoryFiles> =>
    nearestPackageDirectory(directory, root);

/** Reads the package a tsconfig belongs to. */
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

/**
 * Recognizes a comment that turns off type checking for a file.
 * @hime5 repo-kit.project.no-check-pragma
 */
const NO_CHECK_PRAGMA = /^\/\/\s*@ts-nocheck/u;

/**
 * Offset where a file's leading comments are read from.
 * @hime5 repo-kit.project.file-start
 */
const FILE_START = 0;

/** Tells whether a file opts out of type checking, so checks that need types skip it. */
const skipsTypeChecking = (sourceFile: SourceFile): boolean =>
  pipe(
    getLeadingCommentRanges(sourceFile.text, FILE_START) ?? [],
    Arr.some((range) => NO_CHECK_PRAGMA.test(Str.slice(range.pos, range.end)(sourceFile.text))),
  );

/** Creates the program and checker of a project and indexes its dependencies. */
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
  const library = yield* libraryIndex(libraries)(checker)(entries);
  const projectFiles: ReadonlySet<string> = new Set(
    pipe(
      parsed.fileNames,
      Arr.filter((fileName) => !generated.includes(fileName)),
    ),
  );
  return {
    packageName: info.name,
    workspaceDependencies: info.workspaceDependencies,
    program,
    checker,
    sourceFiles: pipe(
      program.getSourceFileNames(),
      Arr.filter((fileName) => projectFiles.has(fileName)),
      Arr.flatMap((fileName) =>
        Option.toArray(Option.fromUndefinedOr(program.getSourceFile(fileName))),
      ),
      Arr.filter((sourceFile) => !sourceFile.isDeclarationFile && !skipsTypeChecking(sourceFile)),
    ),
    library,
  } satisfies Project;
});

/** The TypeScript service and dependency cache shared by every project in a run. */
export interface Compiler {
  readonly api: API;
  readonly libraries: LibraryCache;
}

/**
 * What every project of a run shares: the compiler, the repository root and the generated files.
 */
export interface Workspace {
  readonly compiler: Compiler;
  readonly root: string;
  readonly generated: readonly string[];
}

/**
 * Starts the TypeScript service for a run and stops it when the run ends.
 * @hime5 repo-kit.project.typescript-compiler
 */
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

/** Loads one TypeScript project, if its config includes files. */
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

/** Frees the memory a loaded program holds. */
const releaseProject = (project: Project): Effect.Effect<void> =>
  Effect.sync(() => {
    project.program.dispose();
  });

/**
 * Runs work on a loaded project and frees the project afterwards, one project at a time to keep
 * memory low.
 */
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

/** Tells whether any file of a project contains a text, to skip projects a check cannot concern. */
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
