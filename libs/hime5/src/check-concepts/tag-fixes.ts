import { Array as Arr, Option, Order, pipe } from "effect";

import type { Problem } from "#/repo-kit/index.ts";

import { CONCEPT_TAG_RULE } from "./concept-tags.ts";
import type { ProjectFacts } from "./facts.ts";
import type { MissingTag } from "./tag-changes.ts";
import type { TagFix } from "./tag-edits.ts";

type Place = Pick<Problem, "column" | "file" | "line">;

/** @hime5 hime5.check-concepts.tag-fixes.already-defined */
const ALREADY_DEFINED = "the concept id is already defined";

/** @hime5 hime5.check-concepts.tag-fixes.skipped-tag */
export interface SkippedTag {
  readonly tag: MissingTag;
  readonly reason: string;
}

/** @hime5 hime5.check-concepts.tag-fixes.assignment */
interface Assignment {
  readonly tagged: readonly MissingTag[];
  readonly skipped: readonly SkippedTag[];
}

const placeOf = ({ file, line, column }: Place): string =>
  `${file}:${String(line)}:${String(column)}`;

export const byPlace: Order.Order<Place> = Order.combineAll([
  Order.mapInput(Order.String, ({ file }: Place) => file),
  Order.mapInput(Order.Number, ({ line }: Place) => line),
  Order.mapInput(Order.Number, ({ column }: Place) => column),
]);

const conceptIdsIn = (facts: readonly ProjectFacts[]): ReadonlySet<string> =>
  new Set(
    pipe(
      facts,
      Arr.flatMap(({ ownerScan }) => ownerScan.concepts),
      Arr.map(({ conceptId }) => conceptId),
    ),
  );

const missingTagsIn = (facts: readonly ProjectFacts[]): readonly MissingTag[] => {
  const missing = pipe(
    facts,
    Arr.flatMap(({ tagChanges }) => tagChanges.missing),
  );
  const placed = new Map(
    pipe(
      missing,
      Arr.map((tag) => [placeOf(tag), tag] as const),
    ),
  );
  return Arr.sort(placed.values(), byPlace);
};

export const assignedTags = (facts: readonly ProjectFacts[]): Assignment => {
  const taken = new Set(conceptIdsIn(facts));
  const tagged: MissingTag[] = [];
  const skipped: SkippedTag[] = [];
  for (const tag of missingTagsIn(facts)) {
    const reason = Option.orElse(tag.blocker, () =>
      Option.liftPredicate(ALREADY_DEFINED, () => taken.has(tag.conceptId)),
    );
    Option.match(reason, {
      onNone: () => {
        taken.add(tag.conceptId);
        tagged.push(tag);
      },
      onSome: (found) => {
        skipped.push({ tag, reason: found });
      },
    });
  }
  return { tagged, skipped };
};

const isTagProblem = ({ rule }: Problem): boolean => rule === CONCEPT_TAG_RULE;

const fixesIn = (facts: readonly ProjectFacts[]): ReadonlyMap<string, TagFix> => {
  const derived = pipe(
    facts,
    Arr.flatMap(({ tagChanges }) => tagChanges.derived),
  );
  return new Map(
    pipe(
      [...assignedTags(facts).tagged, ...derived],
      Arr.flatMap((change) =>
        pipe(
          change.fix,
          Option.map((fix) => [placeOf(change), fix] as const),
          Option.toArray,
        ),
      ),
    ),
  );
};

/** @stability experimental */
export const withTagFixes = (
  facts: readonly ProjectFacts[],
  problems: readonly Problem[],
): readonly Problem[] => {
  const fixes = fixesIn(facts);
  return pipe(
    problems,
    Arr.map((problem) => {
      const place = placeOf(problem);
      return pipe(
        Option.fromUndefinedOr(fixes.get(place)),
        Option.filter(() => isTagProblem(problem)),
        Option.match({ onNone: () => problem, onSome: (fix) => ({ ...problem, fix }) }),
      );
    }),
  );
};
