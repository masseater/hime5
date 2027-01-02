import * as glossary from "@r_masseater/glossary";
import { definePlugin, defineRule } from "@r_masseater/hime5";
import type { hime5 } from "@r_masseater/hime5";
import { Array as Arr, Predicate, Record as Rec, pipe } from "effect";

type Hime5Settings = ReturnType<typeof hime5>["settings"]["Type"];

type Rule = Parameters<typeof defineRule>[0];

type RuleName = Parameters<Rule["check"]>[0]["problems"][number]["rule"];

/** @hime5 hime5-rules.index.descriptions */
const DESCRIPTIONS = {
  "concept-name":
    "The name of a declaration and the last part of its concept id say what it means, not only a number, an order or a kind of data",
  "concept-tag":
    "Every module-scope constant that holds a value and every type that no value derives names its concept with one @hime5 tag",
  "duplicate-text": "An untagged constant does not repeat the text of another constant",
  "duplicate-value-set":
    "An untagged place does not write the same finite value set as another place",
  "hand-written-names":
    "A list of names is derived from the declarations that already hold them, not written by hand",
  "library-shape": "An object shape that a dependency already defines is taken from the dependency",
  "library-value-set": "A value set that a dependency already defines is taken from the dependency",
  "owned-literal": "A literal that an owner holds is written through the owner, not spelled again",
  "owner-annotation": "A concept id is defined once, and an @hime5 tag sits where it can be read",
  "owner-extension": "A value set that extends an owner's value set is built from that owner",
  "owner-value-set":
    "A finite value set is derived from the constant that owns it, unless the declaration names a concept of its own",
  "renamed-type": "A type does not only give another type a second name",
  "shared-literal": "A text that a shared package names is imported from it, not spelled again",
} satisfies Readonly<Record<RuleName, string>>;

const reporting = (description: string, name: RuleName): Rule =>
  defineRule({
    meta: { description },
    reports: name,
    check: ({ problems }) =>
      pipe(
        problems,
        Arr.filter(({ rule }) => rule === name),
      ),
  });

/** @hime5 hime5-rules.index.plugin */
const CONCEPTS = definePlugin({ rules: pipe(DESCRIPTIONS, Rec.map(reporting)) });

/** @hime5 hime5-rules.index.glossary-package */
const GLOSSARY = "@r_masseater/glossary";

const isPlainWord = (text: string): boolean => /^[\p{L}\p{N}]+$/u.test(text);

const namedTexts = (
  constants: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string>> =>
  pipe(constants, Rec.filter(Predicate.isString), Rec.filter(Predicate.not(isPlainWord)));

const memberTexts = (
  constants: Readonly<Record<string, unknown>>,
): readonly (readonly [string, string])[] =>
  pipe(
    constants,
    Rec.filter(Predicate.isReadonlyObject),
    Rec.toEntries,
    Arr.flatMap(([name, members]) =>
      pipe(
        namedTexts(members),
        Rec.toEntries,
        Arr.map(([member, text]) => [`${name}.${member}`, text] as const),
      ),
    ),
  );

const textsIn = (
  constants: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string>> => ({
  ...namedTexts(constants),
  ...Rec.fromEntries(memberTexts(constants)),
});

export const recommended = (): Hime5Settings => ({
  sharedConstants: { [GLOSSARY]: textsIn(glossary) },
  plugins: { concepts: CONCEPTS },
  rules: Rec.mapEntries(DESCRIPTIONS, (_description, name) => [`concepts/${name}`, "error"]),
});
