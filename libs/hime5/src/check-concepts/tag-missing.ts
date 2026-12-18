import { isVariableDeclaration, isVariableDeclarationList } from "@r_masseater/repo-kit/compiler";
import type { SourceFile } from "@r_masseater/repo-kit/compiler";
import {
  listConfigFiles,
  openWorkspace,
  packageDirectoryOf,
  withProject,
} from "@r_masseater/repo-kit/project";
import type { Project, Workspace } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { lineOf } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Effect, Option, Order, Record as Rec, pipe } from "effect";

import { conceptIdOf } from "./concept-ids.ts";
import { hasSplitJsDocBlocks, missingConceptTagsIn } from "./concept-tags.ts";
import type { ConceptTargetNode } from "./concept-tags.ts";
import { scanOwners } from "./owner-scan.ts";
import { applyEdits, tagEditOf } from "./tag-edits.ts";
import type { TextEdit } from "./tag-edits.ts";

/** @hime5 hime5.check-concepts.tag-missing.tagged-declaration */
export interface TaggedDeclaration {
  readonly file: string;
  readonly line: number;
  readonly name: string;
  readonly conceptId: string;
}

/** @hime5 hime5.check-concepts.tag-missing.skipped-declaration */
export interface SkippedDeclaration extends TaggedDeclaration {
  readonly reason: string;
}

/** @hime5 hime5.check-concepts.tag-missing.tag-missing-result */
export interface TagMissingResult {
  readonly tagged: readonly TaggedDeclaration[];
  readonly skipped: readonly SkippedDeclaration[];
}

/** @hime5 hime5.check-concepts.tag-missing.candidate */
interface Candidate extends TaggedDeclaration {
  readonly start: number;
  readonly text: string;
  readonly blocker: Option.Option<string>;
  readonly edit: Option.Option<TextEdit>;
}

/** @hime5 hime5.check-concepts.tag-missing.already-defined */
const ALREADY_DEFINED = "the concept id is already defined";

/** @hime5 hime5.check-concepts.tag-missing.shared-statement */
const SHARED_STATEMENT =
  "the statement declares more than one constant, so one JSDoc block cannot name each of them";

/** @hime5 hime5.check-concepts.tag-missing.split-blocks */
const SPLIT_BLOCKS = "its JSDoc tags are split across multiple blocks";

/** @hime5 hime5.check-concepts.tag-missing.no-id */
const NO_ID = "its name gives no concept id";

/** @hime5 hime5.check-concepts.tag-missing.single-declaration */
const SINGLE_DECLARATION = 1;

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

/** @hime5 hime5.check-concepts.tag-missing.naming */
interface Naming {
  readonly packageName: string;
  readonly packageDirectory: string;
}

const candidateOf =
  (naming: Naming, relative: (from: string, to: string) => string) =>
  (sourceFile: SourceFile) =>
  (declaration: ConceptTargetNode): Candidate => {
    const name = declaration.name.getText();
    const conceptId = Option.getOrElse(
      conceptIdOf({
        packageName: naming.packageName,
        modulePath: relative(naming.packageDirectory, sourceFile.fileName),
        symbol: name,
      }),
      () => "",
    );
    const blocker = blockerOf(declaration, conceptId);
    return {
      file: sourceFile.fileName,
      line: lineOf(declaration),
      name,
      conceptId,
      start: declaration.getStart(sourceFile),
      text: sourceFile.text,
      blocker,
      edit: Option.match(blocker, {
        onNone: () => Option.some(tagEditOf(declaration, conceptId)),
        onSome: () => Option.none(),
      }),
    };
  };

const candidatesInProject =
  (naming: Naming, relative: (from: string, to: string) => string) =>
  (project: Project): readonly Candidate[] =>
    pipe(
      project.sourceFiles,
      Arr.flatMap((sourceFile) =>
        pipe(
          missingConceptTagsIn(project.checker, project.program)(sourceFile),
          Arr.map(candidateOf(naming, relative)(sourceFile)),
        ),
      ),
    );

const candidatesIn =
  (workspace: Workspace) =>
  (configPath: string): Effect.Effect<readonly Candidate[], never, RepositoryFiles> =>
    Effect.gen(function* candidatesOfConfig() {
      const files = yield* RepositoryFiles;
      const packageDirectory = yield* packageDirectoryOf(workspace.root)(files.dirname(configPath));
      const found = yield* withProject(workspace)(configPath)((project) =>
        Effect.sync(() =>
          candidatesInProject(
            {
              packageName: Option.getOrElse(project.packageName, () =>
                files.basename(workspace.root),
              ),
              packageDirectory,
            },
            files.relative,
          )(project),
        ),
      );
      return Option.getOrElse(found, (): readonly Candidate[] => []);
    });

const candidateOrder = Order.combine(
  Order.mapInput(Order.String, (candidate: Candidate) => candidate.file),
  Order.mapInput(Order.Number, (candidate: Candidate) => candidate.start),
);

const keyOf = (candidate: Candidate): string => `${candidate.file}#${String(candidate.start)}`;

const sameCandidate = (left: Candidate, right: Candidate): boolean => keyOf(left) === keyOf(right);

const declarationOf = ({ file, line, name, conceptId }: Candidate): TaggedDeclaration => ({
  file,
  line,
  name,
  conceptId,
});

/** @hime5 hime5.check-concepts.tag-missing.assignment */
interface Assignment {
  readonly tagged: readonly Candidate[];
  readonly skipped: readonly SkippedDeclaration[];
}

const assign = (taken: ReadonlySet<string>, candidates: readonly Candidate[]): Assignment => {
  const assigned = new Set<string>();
  const tagged: Candidate[] = [];
  const skipped: SkippedDeclaration[] = [];
  for (const candidate of candidates) {
    const reason = Option.orElse(candidate.blocker, () =>
      Option.liftPredicate(
        ALREADY_DEFINED,
        () => taken.has(candidate.conceptId) || assigned.has(candidate.conceptId),
      ),
    );
    Option.match(reason, {
      onNone: () => {
        assigned.add(candidate.conceptId);
        tagged.push(candidate);
      },
      onSome: (found) => {
        skipped.push({ ...declarationOf(candidate), reason: found });
      },
    });
  }
  return { tagged, skipped };
};

const editsOf = (group: readonly Candidate[]): readonly TextEdit[] =>
  pipe(
    group,
    Arr.flatMap((candidate) => Option.toArray(candidate.edit)),
  );

const writeGroup = (
  group: Arr.NonEmptyReadonlyArray<Candidate>,
): Effect.Effect<void, never, RepositoryFiles> =>
  Effect.gen(function* writeTaggedFile() {
    const files = yield* RepositoryFiles;
    const { file, text } = Arr.headNonEmpty(group);
    yield* files.writeFile(file, applyEdits(text, editsOf(group)));
  });

const writeTagged = (tagged: readonly Candidate[]): Effect.Effect<void, never, RepositoryFiles> =>
  Effect.forEach(Rec.values(Arr.groupBy(tagged, (candidate) => candidate.file)), writeGroup, {
    concurrency: 1,
    discard: true,
  });

export const tagMissing = Effect.fn("tagMissing")(function* tagMissing(root: string) {
  const workspace = yield* openWorkspace(root);
  const configPaths = yield* listConfigFiles(root);
  const ownerScan = yield* scanOwners(workspace, configPaths);
  const taken: ReadonlySet<string> = new Set(
    pipe(
      ownerScan.concepts,
      Arr.map((concept) => concept.conceptId),
    ),
  );
  const found = yield* Effect.forEach(configPaths, candidatesIn(workspace), { concurrency: 1 });
  const candidates = Arr.sort(Arr.dedupeWith(Arr.flatten(found), sameCandidate), candidateOrder);
  const { tagged, skipped } = assign(taken, candidates);
  yield* writeTagged(tagged);
  return {
    tagged: pipe(tagged, Arr.map(declarationOf)),
    skipped,
  } satisfies TagMissingResult;
}, Effect.scoped);
