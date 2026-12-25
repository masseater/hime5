import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { columnOf, lineOf } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { isVariableDeclaration, isVariableDeclarationList } from "#/compiler.ts";
import type { SourceFile } from "#/compiler.ts";
import { packageDirectoryOf } from "#/repo-kit/index.ts";
import type { Problem, Project } from "#/repo-kit/index.ts";

import { conceptIdOf } from "./concept-ids.ts";
import {
  CONCEPT_TAG_RULE,
  hasSplitJsDocBlocks,
  missingConceptTagsIn,
  moduleDeclarationsIn,
  tagsDerivedDeclaration,
} from "./concept-tags.ts";
import type { ConceptTargetNode } from "./concept-tags.ts";
import { fixOf, tagEditOf, tagRemovalOf } from "./tag-edits.ts";
import type { TagFix } from "./tag-edits.ts";

type TagPlace = Pick<Problem, "column" | "file" | "line">;

/** @hime5 hime5.check-concepts.tag-changes.missing-tag */
export interface MissingTag extends TagPlace {
  readonly name: string;
  readonly conceptId: string;
  readonly digest: string;
  readonly blocker: Option.Option<string>;
  readonly fix: Option.Option<TagFix>;
}

/** @hime5 hime5.check-concepts.tag-changes.derived-tag */
export interface DerivedTag extends TagPlace {
  readonly fix: Option.Option<TagFix>;
}

/** @hime5 hime5.check-concepts.tag-changes.tag-changes */
export interface TagChanges {
  readonly missing: readonly MissingTag[];
  readonly derived: readonly DerivedTag[];
}

/** @hime5 hime5.check-concepts.tag-changes.no-changes */
export const NO_TAG_CHANGES: TagChanges = { missing: [], derived: [] };

/** @hime5 hime5.check-concepts.tag-changes.shared-statement */
const SHARED_STATEMENT =
  "the statement declares more than one constant, so one JSDoc block cannot name each of them";

/** @hime5 hime5.check-concepts.tag-changes.split-blocks */
const SPLIT_BLOCKS = "its JSDoc tags are split across multiple blocks";

/** @hime5 hime5.check-concepts.tag-changes.no-id */
const NO_ID = "its name gives no concept id";

/** @hime5 hime5.check-concepts.tag-changes.single-declaration */
const SINGLE_DECLARATION = 1;

/** @hime5 hime5.check-concepts.tag-changes.reading */
export interface Reading {
  readonly root: string;
  readonly configPath: string;
  readonly project: Project;
}

/** @hime5 hime5.check-concepts.tag-changes.naming */
interface Naming {
  readonly packageName: string;
  readonly modulePathOf: (file: string) => string;
}

const sharesStatement = (declaration: ConceptTargetNode): boolean =>
  isVariableDeclaration(declaration) &&
  isVariableDeclarationList(declaration.parent) &&
  declaration.parent.declarations.length > SINGLE_DECLARATION;

const blockerOf = (declaration: ConceptTargetNode, conceptId: string): Option.Option<string> => {
  if (sharesStatement(declaration)) {
    return Option.some(SHARED_STATEMENT);
  }
  if (hasSplitJsDocBlocks(declaration)) {
    return Option.some(SPLIT_BLOCKS);
  }
  if (conceptId === "") {
    return Option.some(NO_ID);
  }
  return Option.none();
};

const placeOf = (declaration: ConceptTargetNode): TagPlace => ({
  file: declaration.getSourceFile().fileName,
  line: lineOf(declaration),
  column: columnOf(declaration),
});

const missingTagOf =
  (naming: Naming, digest: string) =>
  (declaration: ConceptTargetNode): MissingTag => {
    const place = placeOf(declaration);
    const name = declaration.name.getText();
    const conceptId = Option.getOrElse(
      conceptIdOf({
        packageName: naming.packageName,
        modulePath: naming.modulePathOf(place.file),
        symbol: name,
      }),
      () => "",
    );
    const blocker = blockerOf(declaration, conceptId);
    return {
      ...place,
      name,
      conceptId,
      digest,
      blocker,
      fix: Option.match(blocker, {
        onNone: () =>
          Option.some(fixOf(declaration.getSourceFile().text)(tagEditOf(declaration, conceptId))),
        onSome: () => Option.none(),
      }),
    };
  };

const derivedTagsIn =
  ({ checker, program }: Project) =>
  (sourceFile: SourceFile): readonly DerivedTag[] =>
    pipe(
      moduleDeclarationsIn(sourceFile),
      Arr.filter(tagsDerivedDeclaration(checker, program)),
      Arr.map((declaration) => ({
        ...placeOf(declaration),
        fix: Option.map(tagRemovalOf(declaration), fixOf(sourceFile.text)),
      })),
    );

const namingOf = Effect.fn(function* namingOf({ root, configPath, project }: Reading) {
  const files = yield* RepositoryFiles;
  const packageDirectory = yield* packageDirectoryOf(root)(files.dirname(configPath));
  const naming: Naming = {
    packageName: Option.getOrElse(project.packageName, () => files.basename(root)),
    modulePathOf: (file) => files.relative(packageDirectory, file),
  };
  return naming;
});

const missingTagsIn =
  ({ checker, program }: Project, naming: Naming) =>
  (sourceFile: SourceFile): Effect.Effect<readonly MissingTag[], never, RepositoryFiles> =>
    Effect.gen(function* missingInFile() {
      const files = yield* RepositoryFiles;
      const digest = yield* files.hash(sourceFile.text);
      return pipe(
        missingConceptTagsIn(checker, program)(sourceFile),
        Arr.map(missingTagOf(naming, digest)),
      );
    });

const reportedFiles = (
  { sourceFiles }: Project,
  problems: readonly Problem[],
): readonly SourceFile[] => {
  const reported = new Set(
    pipe(
      problems,
      Arr.filter(({ rule }) => rule === CONCEPT_TAG_RULE),
      Arr.map(({ file }) => file),
    ),
  );
  return pipe(
    sourceFiles,
    Arr.filter(({ fileName }) => reported.has(fileName)),
  );
};

export const tagChangesOf = Effect.fn(function* tagChangesOf(
  reading: Reading,
  problems: readonly Problem[],
) {
  const reported = reportedFiles(reading.project, problems);
  if (!Arr.isReadonlyArrayNonEmpty(reported)) {
    return NO_TAG_CHANGES;
  }
  const naming = yield* namingOf(reading);
  const missing = yield* Effect.forEach(reported, missingTagsIn(reading.project, naming), {
    concurrency: 1,
  });
  return {
    missing: Arr.flatten(missing),
    derived: pipe(reported, Arr.flatMap(derivedTagsIn(reading.project))),
  } satisfies TagChanges;
});
