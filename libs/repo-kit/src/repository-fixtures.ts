import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { Context, Effect, FileSystem, Layer, Path, Record as Rec } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { RepositoryFiles, nodeRepositoryFiles } from "./repository-files.ts";

export class FixtureFiles extends Context.Service<
  FixtureFiles,
  {
    readonly makeTempDirectory: Effect.Effect<string, never, Scope.Scope>;
    readonly writeFile: (file: string, source: string) => Effect.Effect<void>;
    readonly symlink: (target: string, link: string) => Effect.Effect<void>;
    readonly commitAll: (root: string) => Effect.Effect<void>;
    readonly commit: (root: string) => Effect.Effect<void>;
    readonly setOrigin: (root: string, url: string) => Effect.Effect<void>;
  }
>()("@r_masseater/repo-kit/repository-fixtures/FixtureFiles") {}

/**
 * Fixture operations backed by temporary directories and real git commands.
 * @hime5 repo-kit.repository-fixtures.fixture-files
 */
const fixtureFiles = Layer.effect(
  FixtureFiles,
  Effect.gen(function* fixtureFiles() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const git = (root: string, args: readonly string[]): Effect.Effect<void> =>
      Effect.gen(function* runGit() {
        const handle = yield* ChildProcess.make("git", args, { cwd: root, stdin: "ignore" });
        yield* handle.exitCode;
      }).pipe(
        Effect.scoped,
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.orDie,
      );
    const makeParent = (file: string): Effect.Effect<void> =>
      fs.makeDirectory(path.dirname(file), { recursive: true }).pipe(Effect.orDie);
    const commitAs = (root: string, message: string): Effect.Effect<void> =>
      git(root, [
        "-c",
        "user.name=msch",
        "-c",
        "user.email=msch@example.com",
        "commit",
        "-qm",
        message,
      ]);
    return FixtureFiles.of({
      makeTempDirectory: fs.makeTempDirectoryScoped({ prefix: "msch-" }).pipe(Effect.orDie),
      writeFile: (file, source) =>
        makeParent(file).pipe(Effect.andThen(fs.writeFileString(file, source)), Effect.orDie),
      symlink: (target, link) =>
        makeParent(link).pipe(Effect.andThen(fs.symlink(target, link)), Effect.orDie),
      commitAll: (root) => git(root, ["init", "-q"]).pipe(Effect.andThen(git(root, ["add", "-A"]))),
      setOrigin: (root, url) =>
        git(root, ["init", "-q"]).pipe(
          Effect.andThen(git(root, ["config", "remote.origin.url", url])),
        ),
      commit: (root) => commitAs(root, "base"),
    });
  }),
);

/**
 * Services that tests need to build repositories and read them through RepositoryFiles.
 * @hime5 repo-kit.repository-fixtures.layer
 */
export const fixtureLayer = fixtureFiles.pipe(
  Layer.provideMerge(nodeRepositoryFiles),
  Layer.provide(nodeServicesLayer),
);

/** Writes the given files into a fresh temporary directory. */
export const directoryWith = Effect.fn("directoryWith")(function* directoryWith(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* fixtures.makeTempDirectory;
  yield* Effect.forEach(
    Rec.toEntries(files),
    ([fileName, source]) => fixtures.writeFile(repositoryFiles.join(root, fileName), source),
    { concurrency: 1, discard: true },
  );
  return root;
});

/** Writes the given files into a fresh git repository and commits them. */
export const gitRepositoryWith = Effect.fn("gitRepositoryWith")(function* gitRepositoryWith(
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const root = yield* directoryWith(files);
  yield* fixtures.commitAll(root);
  return root;
});

/**
 * Builds a repository that commits one set of files and leaves a second set as uncommitted changes.
 */
export const changedRepositoryWith = Effect.fn("changedRepositoryWith")(
  function* changedRepositoryWith(
    before: Readonly<Record<string, string>>,
    after: Readonly<Record<string, string>>,
  ) {
    const fixtures = yield* FixtureFiles;
    const repositoryFiles = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith(before);
    yield* fixtures.commit(root);
    yield* Effect.forEach(
      Rec.toEntries(after),
      ([fileName, source]) => fixtures.writeFile(repositoryFiles.join(root, fileName), source),
      { concurrency: 1, discard: true },
    );
    return root;
  },
);
