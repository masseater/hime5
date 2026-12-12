import { CACHE_DIRECTORY_NAME } from "@r_masseater/node-repo/plugin-kit";
import { Context } from "effect";
import type { Effect, Option } from "effect";

/** @hime5 repo-kit.repository-files.node-modules */
export const NODE_MODULES = "node_modules";

export const cacheDirectoryOf = (tool: string): readonly string[] => [
  NODE_MODULES,
  CACHE_DIRECTORY_NAME,
  tool,
];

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
    readonly gitOutput: (
      root: string,
      args: readonly string[],
    ) => Effect.Effect<Option.Option<string>>;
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
