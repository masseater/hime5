import {
  NodeChildProcessSpawner,
  NodeFileSystem,
  NodePath,
  NodeStdio,
} from "@effect/platform-node-shared";
import { CACHE_DIRECTORY_NAME } from "@r_masseater/node-repo/plugin-kit";
import { groupOf } from "@r_masseater/node-repo/text";
import {
  Array as Arr,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { Digest } from "effect/crypto";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/**
 * Node file system, path, standard IO and process services that repository reads run on.
 * @internal
 * @hime5 repo-kit.repository-files.node-services
 */
export const nodeServicesLayer = Layer.provideMerge(
  NodeChildProcessSpawner.layer,
  Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, NodeStdio.layer),
);

/**
 * Size given to a file that cannot be read.
 * @hime5 repo-kit.repository-files.missing-size
 */
const MISSING_SIZE = 0;

/**
 * Milliseconds in a second, to turn git timestamps into times.
 * @hime5 repo-kit.repository-files.milliseconds
 */
const MILLISECONDS = 1000;

/**
 * git pathspec of the files marked as generated.
 * @hime5 repo-kit.repository-files.generated-pathspec
 */
const GENERATED_PATHSPEC = ":(attr:linguist-generated)";

/**
 * git pathspecs that leave out vendored and generated files.
 * @hime5 repo-kit.repository-files.owned-pathspecs
 */
const OWNED_PATHSPECS = [":(exclude,attr:linguist-vendored)", ":(exclude,attr:linguist-generated)"];

/**
 * Directory where installed packages sit.
 * @hime5 repo-kit.repository-files.node-modules
 */
export const NODE_MODULES = "node_modules";

/** Names the cache directory of a tool under node_modules. */
export const cacheDirectoryOf = (tool: string): readonly string[] => [
  NODE_MODULES,
  CACHE_DIRECTORY_NAME,
  tool,
];

/**
 * git ls-files arguments that list tracked and untracked files outside node_modules.
 * @hime5 repo-kit.repository-files.listed-args
 */
const LISTED_ARGS = ["--cached", "--others", "--exclude-standard", `--exclude=${NODE_MODULES}/`];

/**
 * git ls-files arguments that list ignored files.
 * @hime5 repo-kit.repository-files.ignored-args
 */
const IGNORED_ARGS = ["--others", "--ignored", "--exclude-standard"];

/**
 * git ls-files arguments that list tracked files.
 * @hime5 repo-kit.repository-files.tracked-args
 */
const TRACKED_ARGS = ["--cached"];

/**
 * git ls-files arguments that list staged entries with their modes.
 * @hime5 repo-kit.repository-files.staged-args
 */
const STAGED_ARGS = ["--stage"];

/**
 * git log arguments that list recent commits with the files each changed.
 * @hime5 repo-kit.repository-files.history-args
 */
const HISTORY_ARGS = [
  "log",
  "--max-count=300",
  "--no-merges",
  "--format=%n%h %as %s",
  "--name-only",
];

/**
 * Staged entry of a symbolic link, with its path.
 * @hime5 repo-kit.repository-files.link-entry
 */
const LINK_ENTRY = /^120000 \S+ \d+\t(?<name>.+)$/u;

export class RepositoryFiles extends Context.Service<
  RepositoryFiles,
  {
    readonly readFile: (file: string) => Effect.Effect<Option.Option<string>>;
    readonly exists: (file: string) => Effect.Effect<boolean>;
    readonly realPath: (file: string) => Effect.Effect<string>;
    readonly readDirectory: (directory: string) => Effect.Effect<readonly string[]>;
    readonly walkDirectory: (directory: string) => Effect.Effect<readonly string[]>;
    readonly writeFile: (file: string, text: string) => Effect.Effect<void>;
    readonly removeFile: (file: string) => Effect.Effect<void>;
    readonly hash: (text: string) => Effect.Effect<string>;
    readonly hashFile: (file: string) => Effect.Effect<Option.Option<string>>;
    readonly generatedFiles: (root: string) => Effect.Effect<readonly string[]>;
    readonly listedFiles: (root: string) => Effect.Effect<readonly string[]>;
    readonly ownedFiles: (root: string) => Effect.Effect<readonly string[]>;
    readonly linkedFiles: (root: string) => Effect.Effect<readonly string[]>;
    readonly readLink: (file: string) => Effect.Effect<Option.Option<string>>;
    readonly mergeBase: (root: string, revision: string) => Effect.Effect<Option.Option<string>>;
    readonly originUrl: (root: string) => Effect.Effect<Option.Option<string>>;
    readonly history: (root: string) => Effect.Effect<string>;
    readonly changedFiles: (root: string, revision: string) => Effect.Effect<readonly string[]>;
    readonly commitMessages: (root: string, revision: string) => Effect.Effect<readonly string[]>;
    readonly readAtRevision: (
      root: string,
      revision: string,
      name: string,
    ) => Effect.Effect<Option.Option<string>>;
    readonly committedAt: (root: string, name: string) => Effect.Effect<Option.Option<number>>;
    readonly matchingFiles: (
      root: string,
      pathspecs: readonly string[],
    ) => Effect.Effect<readonly string[]>;
    readonly trackedFiles: (
      root: string,
      pathspecs: readonly string[],
    ) => Effect.Effect<readonly string[]>;
    readonly ignoredPaths: (
      root: string,
      paths: readonly string[],
    ) => Effect.Effect<readonly string[]>;
    readonly ignoredFiles: (
      root: string,
      pathspecs: readonly string[],
    ) => Effect.Effect<readonly string[]>;
    readonly isDirectory: (file: string) => Effect.Effect<Option.Option<boolean>>;
    readonly fileSize: (file: string) => Effect.Effect<number>;
    readonly join: (...segments: readonly string[]) => string;
    readonly resolve: (...segments: readonly string[]) => string;
    readonly relative: (from: string, to: string) => string;
    readonly dirname: (file: string) => string;
    readonly basename: (file: string) => string;
  }
>()("@r_masseater/repo-kit/repository-files/RepositoryFiles") {}

/**
 * Exit code of a git command that worked.
 * @hime5 repo-kit.repository-files.success
 */
const SUCCESS = 0;

/** Runs git in a repository and returns its output, or none when it fails. */
type GitText = (root: string, args: readonly string[]) => Effect.Effect<Option.Option<string>>;

/**
 * Runs git commands and reads their whole output.
 * @hime5 repo-kit.repository-files.git-text
 */
const gitTextService = Effect.gen(function* gitTextService() {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const gitText: GitText = (root, args) =>
    Effect.gen(function* readText() {
      const handle = yield* ChildProcess.make("git", args, { cwd: root, stdin: "ignore" });
      const text = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
      const code = yield* handle.exitCode;
      return Option.liftPredicate(text, () => code === SUCCESS);
    }).pipe(
      Effect.scoped,
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.orElseSucceed(() => Option.none<string>()),
    );
  return gitText;
});

/** Runs git in a repository and splits its output into paths. */
type GitPaths = (
  root: string,
  args: readonly string[],
  separator: string,
) => Effect.Effect<readonly string[]>;

/**
 * Runs git commands and splits their output into paths.
 * @hime5 repo-kit.repository-files.git-paths
 */
const gitPathsService = Effect.gen(function* gitPathsService() {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const gitPaths: GitPaths = (root, args, separator) =>
    Effect.gen(function* listPaths() {
      const handle = yield* ChildProcess.make("git", args, {
        cwd: root,
        stdin: "ignore",
      });
      const listed = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
      return pipe(Str.split(listed, separator), Arr.filter(Str.isNonEmpty));
    }).pipe(
      Effect.scoped,
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.orElseSucceed((): readonly string[] => []),
    );
  return gitPaths;
});

/** Reads the path of a staged symbolic link. */
const linkName = (entry: string): readonly string[] =>
  Option.toArray(groupOf("name")(LINK_ENTRY.exec(entry)));

/** File operations that the check caches need. */
type CacheOperations = Pick<
  typeof RepositoryFiles.Service,
  "walkDirectory" | "writeFile" | "removeFile" | "hash" | "hashFile"
>;

/**
 * Encodes text to bytes for hashing.
 * @hime5 repo-kit.repository-files.encoder
 */
const encoder = new TextEncoder();

/** Builds the file operations of the check caches on the platform services. */
const cacheOperations = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  digest: Digest.Digest["Service"],
): CacheOperations => ({
  walkDirectory: (directory) =>
    fs
      .readDirectory(directory, { recursive: true })
      .pipe(Effect.orElseSucceed((): readonly string[] => [])),
  writeFile: (file, text) =>
    fs
      .makeDirectory(path.dirname(file), { recursive: true })
      .pipe(Effect.andThen(fs.writeFileString(file, text)), Effect.ignore),
  removeFile: (file) => fs.remove(file, { force: true }).pipe(Effect.ignore),
  hash: (text) => digest.digestHex(Digest.sha256, encoder.encode(text)),
  hashFile: (file) =>
    fs.readFile(file).pipe(
      Effect.flatMap((bytes) => digest.digestHex(Digest.sha256, bytes)),
      Effect.option,
    ),
});

/** Lists files with git ls-files. */
const gitFiles =
  (gitPaths: GitPaths) =>
  (root: string, args: readonly string[]): Effect.Effect<readonly string[]> =>
    gitPaths(root, ["ls-files", "-z", ...args], "\0");

/** Builds the operations that read commit messages and commit times. */
const gitHistory = (
  gitText: GitText,
): Pick<RepositoryFiles["Service"], "commitMessages" | "committedAt"> => ({
  commitMessages: (root, revision) =>
    gitText(root, ["log", `${revision}..HEAD`, "--format=%B%x00"]).pipe(
      Effect.map(
        Option.match({
          onNone: (): readonly string[] => [],
          onSome: (text) => Str.split(text, "\0"),
        }),
      ),
    ),
  committedAt: (root, name) =>
    gitText(root, ["log", "-1", "--format=%ct", "HEAD", "--", name]).pipe(
      Effect.map(Option.map(Str.trim)),
      Effect.map(Option.filter(Str.isNonEmpty)),
      Effect.map(Option.map((seconds) => Number(seconds) * MILLISECONDS)),
    ),
});

/** Builds the operations that list files and changes with git. */
const gitOperations = (
  gitPaths: GitPaths,
  gitText: GitText,
): Pick<
  RepositoryFiles["Service"],
  | "changedFiles"
  | "ignoredFiles"
  | "ignoredPaths"
  | "linkedFiles"
  | "listedFiles"
  | "matchingFiles"
  | "mergeBase"
  | "originUrl"
  | "history"
  | "ownedFiles"
  | "readAtRevision"
  | "trackedFiles"
> => {
  const files = gitFiles(gitPaths);
  return {
    listedFiles: (root) => files(root, LISTED_ARGS),
    ownedFiles: (root) => files(root, [...LISTED_ARGS, "--", ...OWNED_PATHSPECS]),
    linkedFiles: (root) => files(root, STAGED_ARGS).pipe(Effect.map(Arr.flatMap(linkName))),
    mergeBase: (root, revision) =>
      gitText(root, ["merge-base", "HEAD", revision]).pipe(
        Effect.map(Option.map(Str.trim)),
        Effect.map(Option.filter(Str.isNonEmpty)),
      ),
    originUrl: (root) =>
      gitText(root, ["config", "--get", "remote.origin.url"]).pipe(
        Effect.map(Option.map(Str.trim)),
        Effect.map(Option.filter(Str.isNonEmpty)),
      ),
    history: (root) => gitText(root, HISTORY_ARGS).pipe(Effect.map(Option.getOrElse(() => ""))),
    changedFiles: (root, revision) =>
      gitPaths(root, ["diff", "--name-only", "--no-renames", "-z", revision], "\0"),
    readAtRevision: (root, revision, name) => gitText(root, ["show", `${revision}:${name}`]),
    matchingFiles: (root, pathspecs) => files(root, [...LISTED_ARGS, "--", ...pathspecs]),
    trackedFiles: (root, pathspecs) => files(root, [...TRACKED_ARGS, "--", ...pathspecs]),
    ignoredFiles: (root, pathspecs) => files(root, [...IGNORED_ARGS, "--", ...pathspecs]),
    ignoredPaths: (root, paths) => gitPaths(root, ["check-ignore", "--", ...paths], "\n"),
  };
};

/**
 * Reads repositories through the Node file system and git.
 * @hime5 repo-kit.repository-files.node
 */
export const nodeRepositoryFiles = Layer.effect(
  RepositoryFiles,
  Effect.gen(function* nodeRepositoryFiles() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const digest = yield* Digest.Digest;
    const gitPaths = yield* gitPathsService;
    const gitText = yield* gitTextService;
    return RepositoryFiles.of({
      generatedFiles: (root) =>
        gitFiles(gitPaths)(root, ["--", GENERATED_PATHSPEC]).pipe(
          Effect.map(Arr.map((file) => path.join(root, file))),
        ),
      ...gitOperations(gitPaths, gitText),
      ...gitHistory(gitText),
      readLink: (file) => fs.readLink(file).pipe(Effect.option),
      readFile: (file) => fs.readFileString(file).pipe(Effect.option),
      exists: (file) => fs.exists(file).pipe(Effect.orElseSucceed(() => false)),
      realPath: (file) => fs.realPath(file).pipe(Effect.orElseSucceed(() => file)),
      readDirectory: (directory) =>
        fs.readDirectory(directory).pipe(Effect.orElseSucceed((): readonly string[] => [])),
      ...cacheOperations(fs, path, digest),
      isDirectory: (file) =>
        fs.stat(file).pipe(
          Effect.map((info) => info.type === "Directory"),
          Effect.option,
        ),
      fileSize: (file) =>
        fs.stat(file).pipe(
          Effect.map((info) => Number(info.size)),
          Effect.orElseSucceed(() => MISSING_SIZE),
        ),
      join: (...segments) => path.join(...segments),
      resolve: (...segments) => path.resolve(...segments),
      relative: (from, to) => path.relative(from, to),
      dirname: (file) => path.dirname(file),
      basename: (file) => path.basename(file),
    });
  }),
).pipe(Layer.provide(nodeServicesLayer), Layer.provide(Digest.layerWebCrypto));
