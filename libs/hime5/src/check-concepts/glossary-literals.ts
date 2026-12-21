import {
  isLiteralTypeNode,
  isPropertyAssignment,
  isStringLiteral,
  isVariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import type { SourceFile, StringLiteral } from "@r_masseater/repo-kit/compiler";
import { problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import type { SourceCheck } from "@r_masseater/repo-kit/project";
import { descendantsOf } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";

import { isTestFilePath } from "#/concept-report.ts";

import { isModuleSpecifier } from "./free-literals.ts";

/**
 * @hime5 hime5.glossary-literals.glossaries
 * @stability experimental
 */
export type Glossaries = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** @hime5 hime5.glossary-literals.entry */
interface GlossaryEntry {
  readonly module: string;
  readonly name: string;
}

const stringsOf = (value: unknown): readonly string[] => {
  if (Predicate.isString(value)) {
    return [value];
  }
  if (Arr.isArray(value)) {
    return pipe(value, Arr.filter(Predicate.isString));
  }
  return [];
};

const entriesOf = (glossaries: Glossaries): ReadonlyMap<string, GlossaryEntry> =>
  new Map(
    pipe(
      Rec.toEntries(glossaries),
      Arr.flatMap(([module, values]) =>
        pipe(
          Rec.toEntries(values),
          Arr.flatMap(([name, value]) =>
            pipe(
              stringsOf(value),
              Arr.map((text) => [text, { module, name }] as const),
            ),
          ),
        ),
      ),
    ),
  );

const declaredNames = (sourceFile: SourceFile): ReadonlySet<string> =>
  new Set(
    pipe(
      descendantsOf(sourceFile),
      Arr.filter(isVariableDeclaration),
      Arr.map((declaration) => declaration.name.getText()),
    ),
  );

const definedModules =
  (glossaries: Glossaries) =>
  (sourceFile: SourceFile): ReadonlySet<string> => {
    const declared = declaredNames(sourceFile);
    return new Set(
      pipe(
        Rec.toEntries(glossaries),
        Arr.filter(([, values]) =>
          pipe(
            Rec.keys(values),
            Arr.every((name) => declared.has(name)),
          ),
        ),
        Arr.map(([module]) => module),
      ),
    );
  };

const isSpelledHere = (node: StringLiteral): boolean => {
  const { parent } = node;
  return (
    isModuleSpecifier(node) ||
    isLiteralTypeNode(parent) ||
    (isPropertyAssignment(parent) && parent.name === node)
  );
};

const problemOf =
  (entries: ReadonlyMap<string, GlossaryEntry>, defined: ReadonlySet<string>) =>
  (node: StringLiteral): Option.Option<Problem> =>
    pipe(
      Option.fromUndefinedOr(entries.get(node.text)),
      Option.filter(({ module }) => !defined.has(module)),
      Option.map(({ module, name }) =>
        problemAt({
          rule: "owned-literal",
          message: `${node.getText()} is ${name} of ${module}. Import it instead of writing the literal.`,
        })(node),
      ),
    );

/** @stability experimental */
export const glossaryLiterals =
  (glossaries: Glossaries): SourceCheck =>
  () => {
    const entries = entriesOf(glossaries);
    return (sourceFile: SourceFile): readonly Problem[] => {
      if (sourceFile.isDeclarationFile || isTestFilePath(sourceFile.fileName)) {
        return [];
      }
      const problemIn = problemOf(entries, definedModules(glossaries)(sourceFile));
      return pipe(
        descendantsOf(sourceFile),
        Arr.filter((node): node is StringLiteral => isStringLiteral(node)),
        Arr.filter((node) => !isSpelledHere(node)),
        Arr.map(problemIn),
        Arr.getSomes,
      );
    };
  };
