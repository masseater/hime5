import {
  isBinaryExpression,
  isCallExpression,
  isNewExpression,
  isNumericLiteral,
  isPropertyAssignment,
  isStringLiteral,
  isTypeAliasDeclaration,
  isVariableDeclaration,
  SyntaxKind,
} from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Declaration,
  Node,
  NumericLiteral,
  SourceFile,
  StringLiteral,
  TypeSymbol,
} from "@r_masseater/repo-kit/compiler";
import { CANDIDATE_LIMIT, problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { describeLibraryType } from "@r_masseater/repo-kit/project";
import type { LibraryVocabulary } from "@r_masseater/repo-kit/project";
import {
  isInsideAny,
  declarationsOf,
  descendantsOf,
  importedModulesOf,
  referencedSymbols,
  uniqueByReference,
} from "@r_masseater/repo-kit/syntax";
import { formatValues, isSubsetOf, vocabularyOf } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, pipe } from "effect";

import type { Flow } from "./flows.ts";
import { ownerKeyOf } from "./owners.ts";
import type { Owner } from "./owners.ts";
import type { ValueSite } from "./sites.ts";
import { contextSymbolsOf } from "./slots.ts";

/** Owners, library vocabularies and flows a value site is judged against. */
export interface ValueContext {
  readonly checker: Checker;
  readonly owners: readonly Owner[];
  readonly vocabularies: readonly LibraryVocabulary[];
  readonly flows: readonly Flow[];
}

/** Outcome of judging a value site: problems to report and sites left without any owner. */
export interface SiteVerdict {
  readonly problems: readonly Problem[];
  readonly unowned: readonly ValueSite[];
}

/**
 * How many aliases or variables deep the search follows references to find the owner of a value
 * set.
 * @hime5 hime5.value-checks.owner-search-depth
 */
const OWNER_SEARCH_DEPTH = 4;

/**
 * Count of candidates left out below which the list of library candidates needs no "and more"
 * suffix.
 * @hime5 hime5.value-checks.nothing-hidden
 */
const NOTHING_HIDDEN = 0;

/** Finds the registered owners declared by a symbol itself. */
const directOwners =
  (context: ValueContext) =>
  (symbol: TypeSymbol): readonly Owner[] => {
    const keys = Arr.getSomes(
      pipe(
        declarationsOf(symbol),
        Arr.map((declaration) => ownerKeyOf(declaration)),
      ),
    );
    return pipe(
      context.owners,
      Arr.filter((owner) => keys.includes(owner.key)),
    );
  };

/**
 * Tells whether a declaration is a project type alias or variable whose references may lead to an
 * owner.
 */
const isFollowable = (declaration: Declaration): boolean =>
  !declaration.getSourceFile().isDeclarationFile &&
  (isTypeAliasDeclaration(declaration) || isVariableDeclaration(declaration));

/**
 * Finds the owners a symbol leads to, following project aliases and variables up to a fixed depth
 * without revisiting symbols.
 */
const ownersBehind =
  (context: ValueContext) =>
  (symbol: TypeSymbol, ancestors: readonly TypeSymbol[]): readonly Owner[] => {
    const direct = directOwners(context)(symbol);
    if (Arr.isReadonlyArrayNonEmpty(direct) || ancestors.length >= OWNER_SEARCH_DEPTH) {
      return direct;
    }
    const visited = [...ancestors, symbol];
    return uniqueByReference(
      pipe(
        declarationsOf(symbol),
        Arr.filter((declaration) => isFollowable(declaration)),
        Arr.flatMap((declaration) => referencedSymbols(context.checker)(declaration)),
        Arr.filter((referenced) => !visited.includes(referenced)),
        Arr.flatMap((referenced) => ownersBehind(context)(referenced, visited)),
      ),
    );
  };

/** Renders owners as concept ids with their names for a problem message. */
const describeOwners = (owners: readonly Owner[]): string =>
  pipe(
    owners,
    Arr.map((owner) => `${owner.conceptId} (${owner.name})`),
    Arr.join(", "),
  );

/** Packs problems and unowned sites into one result. */
const verdict = (problems: readonly Problem[], unowned: readonly ValueSite[]): SiteVerdict => ({
  problems,
  unowned,
});

/** Reports a derived value set that adds values its owners do not hold. */
const derivedVerdict =
  (context: ValueContext) =>
  (site: ValueSite): SiteVerdict => {
    const owners = uniqueByReference(
      pipe(
        site.sources,
        Arr.flatMap((source) => ownersBehind(context)(source, [])),
      ),
    );
    const held = pipe(
      owners,
      Arr.flatMap((owner) => owner.values),
    );
    const added = pipe(
      site.values,
      Arr.filter((value) => !isSubsetOf([value], held)),
    );
    if (!Arr.isReadonlyArrayNonEmpty(owners) || !Arr.isReadonlyArrayNonEmpty(added)) {
      return verdict([], []);
    }
    const message = `This set adds ${formatValues(added)} to ${describeOwners(owners)}. Add the values to the owner, or register the wider set as its own concept.`;
    return verdict([problemAt({ rule: "owner-extension", message })(site.node)], []);
  };

/**
 * Names the dependency types an original value set restates, from its flows or from the
 * vocabularies of the modules its file imports.
 */
const libraryCandidates =
  (context: ValueContext) =>
  (site: ValueSite): readonly string[] => {
    const flowing = Arr.dedupe(
      pipe(
        context.flows,
        Arr.filter((flow) => flow.site.node === site.node),
        Arr.map((flow) => flow.target),
      ),
    );
    if (Arr.isReadonlyArrayNonEmpty(flowing)) {
      return flowing;
    }
    if (
      !pipe(
        site.values,
        Arr.some((value) => typeof value === "string"),
      )
    ) {
      return [];
    }
    const imported = importedModulesOf(site.node.getSourceFile());
    return Arr.dedupe(
      pipe(
        context.vocabularies,
        Arr.filter((library) => imported.includes(library.specifier)),
        Arr.filter((library) => isSubsetOf(site.values, library.vocabulary.values)),
        Arr.map((library) => describeLibraryType(library)),
      ),
    );
  };

/** Lists library candidates up to the shown limit, counting the rest as more. */
const listCandidates = (candidates: readonly string[]): string => {
  const shown = pipe(Arr.take(candidates, CANDIDATE_LIMIT), Arr.join(", "));
  const hidden = candidates.length - CANDIDATE_LIMIT;
  if (hidden > NOTHING_HIDDEN) {
    return `${shown} and ${String(hidden)} more`;
  }
  return shown;
};

/**
 * Judges a value set written from scratch: reports it when an owner or a library already holds its
 * values, and otherwise leaves it unowned.
 */
const originalVerdict =
  (context: ValueContext) =>
  (site: ValueSite): SiteVerdict => {
    const owners = pipe(
      context.owners,
      Arr.filter((owner) => isSubsetOf(site.values, owner.values)),
    );
    if (Arr.isReadonlyArrayNonEmpty(owners)) {
      const message = `The values ${formatValues(site.values)} are owned by ${describeOwners(owners)}. Derive this set from the owner instead of restating it.`;
      return verdict([problemAt({ rule: "owner-value-set", message })(site.node)], []);
    }
    const candidates = libraryCandidates(context)(site);
    if (Arr.isReadonlyArrayNonEmpty(candidates)) {
      const message = `The values ${formatValues(site.values)} restate a dependency type: ${listCandidates(candidates)}. Derive this set from the library type.`;
      return verdict([problemAt({ rule: "library-value-set", message })(site.node)], []);
    }
    return verdict([], [site]);
  };

/**
 * Judges one value site as derived when it refers to other value sets and as original otherwise.
 */
export const siteVerdict =
  (context: ValueContext) =>
  (site: ValueSite): SiteVerdict => {
    if (Arr.isReadonlyArrayNonEmpty(site.sources)) {
      return derivedVerdict(context)(site);
    }
    return originalVerdict(context)(site);
  };

/**
 * Syntax kinds whose child expressions are always used as values, where a literal may restate an
 * owned value.
 * @hime5 hime5.value-checks.value-parent-kinds
 */
const VALUE_PARENT_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.ReturnStatement,
  SyntaxKind.ArrayLiteralExpression,
  SyntaxKind.ConditionalExpression,
  SyntaxKind.ParenthesizedExpression,
  SyntaxKind.ArrowFunction,
  SyntaxKind.JsxExpression,
]);

/** Tells whether a node is an argument of a call or construction rather than the callee. */
const isCallArgument = (node: Node, parent: Node): boolean =>
  (isCallExpression(parent) || isNewExpression(parent)) && parent.expression !== node;

/** Tells whether a node initializes a variable or a property. */
const isInitializer = (node: Node, parent: Node): boolean =>
  (isPropertyAssignment(parent) || isVariableDeclaration(parent)) && parent.initializer === node;

/**
 * Tells whether a node is the right side of a binary expression, such as a comparison or
 * assignment.
 */
const isRightOperand = (node: Node, parent: Node): boolean =>
  isBinaryExpression(parent) && parent.right === node;

/**
 * Tests for parent positions that hold a node as a value, used beside the parent kinds that always
 * do.
 * @hime5 hime5.value-checks.value-slots
 */
const VALUE_SLOTS = [isCallArgument, isInitializer, isRightOperand];

/** Tells whether a literal is used as a value, the only place an owned literal is reported. */
const isValuePosition = (node: Node): boolean => {
  const { parent } = node;
  return (
    VALUE_PARENT_KINDS.has(parent.kind) ||
    pipe(
      VALUE_SLOTS,
      Arr.some((isSlot) => isSlot(node, parent)),
    )
  );
};

/**
 * Reports a literal that a closed vocabulary expects when it is a value of an owner, so it should
 * be written through the owner's binding.
 */
const ownedLiteralProblem =
  (context: ValueContext) =>
  (literal: StringLiteral | NumericLiteral): Option.Option<Problem> =>
    Option.fromUndefinedOr(context.checker.getContextualType(literal)).pipe(
      Option.filter((contextual) =>
        vocabularyOf(context.checker)(contextual).pipe(
          Option.exists((vocabulary) => !vocabulary.admitsUnnamedValues),
        ),
      ),
      Option.map(() =>
        pipe(
          contextSymbolsOf(context.checker)(literal),
          Arr.flatMap((symbol) => ownersBehind(context)(symbol, [])),
          uniqueByReference,
          Arr.filter((owner) => isSubsetOf([literal.text], pipe(owner.values, Arr.map(String)))),
        ),
      ),
      Option.filter((owners) => Arr.isReadonlyArrayNonEmpty(owners)),
      Option.map((owners) =>
        problemAt({
          rule: "owned-literal",
          message: `${literal.getText()} is a value of ${describeOwners(owners)}. Write it through the owner's binding instead of as a literal.`,
        })(literal),
      ),
    );

/**
 * Finds the literals of a file in value positions outside the excluded nodes that should go through
 * their owner.
 */
export const ownedLiteralProblems =
  (context: ValueContext) =>
  (sourceFile: SourceFile, excluded: readonly Node[]): readonly Problem[] =>
    Arr.getSomes(
      pipe(
        descendantsOf(sourceFile),
        Arr.filter((node) => isStringLiteral(node) || isNumericLiteral(node)),
        Arr.filter((node) => isValuePosition(node)),
        Arr.filter((node) => !isInsideAny(excluded)(node)),
        Arr.map((node) => ownedLiteralProblem(context)(node)),
      ),
    );
