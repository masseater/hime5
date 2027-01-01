import { definePlugin, defineRule } from "@r_masseater/hime5";
import type { hime5 } from "@r_masseater/hime5";
import { Array as Arr, Record as Rec, pipe } from "effect";

type Hime5Settings = ReturnType<typeof hime5>["settings"]["Type"];

type Rule = Parameters<typeof defineRule>[0];

type RuleName = Parameters<Rule["check"]>[0]["problems"][number]["rule"];

/** @hime5 hime5-rules.index.descriptions */
const DESCRIPTIONS = {
  "concept-name":
    "The name of a declaration and the last part of its concept id say what it means, not only a number, an order or a kind of data",
  "concept-tag":
    "Every module-scope constant that holds a value and every type that no value derives names its concept with one @hime5 tag",
  "duplicate-value-set": "Two untagged places do not write the same finite value set",
  "hand-written-names":
    "A list of names is derived from the declarations that already hold them, not written by hand",
  "library-shape": "An object shape that a dependency already defines is taken from the dependency",
  "library-value-set": "A value set that a dependency already defines is taken from the dependency",
  "owned-literal": "A literal that an owner holds is written through the owner, not spelled again",
  "owner-annotation":
    "A concept id is defined once, and an @hime5 or @hime5-distinct tag sits where it can be read",
  "owner-extension": "A value set that extends an owner's value set is built from that owner",
  "owner-value-set":
    "A finite value set is written only by the constant that owns it, and every other place derives from that owner",
} satisfies Readonly<Record<RuleName, string>>;

const reporting = (description: string, name: string): Rule =>
  defineRule({
    meta: { description },
    check: ({ problems }) =>
      pipe(
        problems,
        Arr.filter(({ rule }) => rule === name),
      ),
  });

/** @hime5 hime5-rules.index.plugin */
const CONCEPTS = definePlugin({ rules: pipe(DESCRIPTIONS, Rec.map(reporting)) });

export const recommended = (): Hime5Settings => ({
  plugins: { concepts: CONCEPTS },
  rules: Rec.mapEntries(DESCRIPTIONS, (_description, name) => [`concepts/${name}`, "error"]),
});
