import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { listConfigFiles, packageDirectoryOf, withProject } from "@r_masseater/repo-kit/project";
import type { Workspace } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { isTestFilePath } from "#/concept-report.ts";

import { openConceptWorkspace } from "./concept-tags.ts";
import { glossaryProblemsIn } from "./glossary-shape.ts";

const packageNameOf = Effect.fn(function* packageNameOf(root: string, configPath: string) {
  const files = yield* RepositoryFiles;
  const directory = yield* packageDirectoryOf(root)(files.dirname(configPath));
  const manifest = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  return pipe(
    manifest,
    Option.flatMap(decodePackageJson),
    Option.flatMap((parsed) => Option.fromUndefinedOr(parsed.name)),
  );
});

const glossaryProjectProblems = (
  workspace: Workspace,
  glossary: string,
): ((configPath: string) => Effect.Effect<readonly Problem[], never, RepositoryFiles>) =>
  Effect.fn(function* readGlossaryProject(configPath: string) {
    const name = yield* packageNameOf(workspace.root, configPath);
    if (!Option.contains(name, glossary)) {
      return [];
    }
    const found = yield* withProject(workspace)(configPath)((project) =>
      Effect.sync(() =>
        pipe(
          project.sourceFiles,
          Arr.filter(
            (sourceFile) => !sourceFile.isDeclarationFile && !isTestFilePath(sourceFile.fileName),
          ),
          Arr.flatMap(glossaryProblemsIn),
        ),
      ),
    );
    return Option.getOrElse(found, (): readonly Problem[] => []);
  });

const glossaryProblemsAt = Effect.fn(function* glossaryProblemsAt(root: string, glossary: string) {
  const workspace = yield* openConceptWorkspace(root);
  const configPaths = yield* listConfigFiles(root);
  const found = yield* Effect.forEach(configPaths, glossaryProjectProblems(workspace, glossary), {
    concurrency: 1,
  });
  return Arr.flatten(found);
}, Effect.scoped);

export const glossaryLiteralProblems = (
  root: string,
  glossary: Option.Option<string>,
): Effect.Effect<readonly Problem[], never, RepositoryFiles> =>
  Option.match(glossary, {
    onNone: () => Effect.succeed([]),
    onSome: (name) => glossaryProblemsAt(root, name),
  });
