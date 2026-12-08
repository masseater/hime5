import {
  getNameOfDeclaration,
  isClassDeclaration,
  isElementAccessExpression,
  isIdentifier,
  isInterfaceDeclaration,
  isPropertyAccessExpression,
  isSignatureDeclaration,
  isTypeAliasDeclaration,
} from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  ClassDeclaration,
  Declaration,
  Expression,
  InterfaceDeclaration,
  Node,
  Program,
  SignatureDeclaration,
  SourceFile,
  TypeNode,
  TypeSymbol,
  Type,
} from "@r_masseater/repo-kit/compiler";
import {
  contains,
  declarationsOf,
  descendantsOf,
  isExternalDeclaration,
  packageOf,
  symbolAt,
} from "@r_masseater/repo-kit/syntax";
import { isSubsetOf, vocabularyOf } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { ValueSite } from "./sites.ts";
import { annotationOf, slotOf } from "./slots.ts";

/**
 * A local value set that is passed into a dependency's slot, together with a readable label of that
 * library target.
 */
export interface Flow {
  readonly site: ValueSite;
  readonly target: string;
}

/**
 * Compiler services and the known value sites needed to trace where a value set flows into a
 * library.
 */
export interface FlowContext {
  readonly checker: Checker;
  readonly program: Program;
  readonly sites: readonly ValueSite[];
}

/**
 * Quoted module path the checker puts in front of a fully qualified name, stripped so the label
 * shows only the type's own name.
 * @hime5 hime5.flows.module-prefix
 */
const MODULE_PREFIX = /^".*?"\./u;

/** Finds the declaration of a symbol that lives in a dependency rather than in the project. */
const externalDeclarationOf =
  (context: FlowContext) =>
  (symbol: TypeSymbol): Option.Option<Declaration> =>
    Arr.findFirst(declarationsOf(symbol), (declaration) =>
      isExternalDeclaration(context.program)(declaration),
    );

/**
 * Labels a contextual type by its alias from a dependency, naming the alias and the package that
 * declares it.
 */
const aliasTarget =
  (context: FlowContext) =>
  (type: Type): Option.Option<string> =>
    Option.fromUndefinedOr(type.getAliasSymbol()).pipe(
      Option.flatMap((alias) =>
        externalDeclarationOf(context)(alias).pipe(
          Option.map(
            (declaration) =>
              `${Str.replace(MODULE_PREFIX, "")(context.checker.getFullyQualifiedName(alias))} from ${packageOf(declaration.getSourceFile().fileName)}`,
          ),
        ),
      ),
    );

/**
 * Recognizes the signature, interface or class that owns a parameter or property, so its name can
 * qualify the slot label.
 */
const isNamedContainer = (
  node: Node,
): node is SignatureDeclaration | InterfaceDeclaration | ClassDeclaration =>
  isSignatureDeclaration(node) || isInterfaceDeclaration(node) || isClassDeclaration(node);

/**
 * Labels the dependency parameter or property an expression is passed to, when that slot accepts a
 * finite set of values.
 */
const slotTarget =
  (context: FlowContext) =>
  (expression: Expression): Option.Option<string> =>
    slotOf(context.checker)(expression).pipe(
      Option.filter((slot) => isExternalDeclaration(context.program)(slot)),
      Option.filter((slot) =>
        Option.isSome(vocabularyOf(context.checker)(context.checker.getTypeAtLocation(slot))),
      ),
      Option.map((slot) => {
        const owner = Option.liftPredicate(slot.parent, isNamedContainer).pipe(
          Option.flatMap((container) => Option.fromUndefinedOr(getNameOfDeclaration(container))),
          Option.map((name) => ` of ${name.getText()}`),
          Option.getOrElse(() => ""),
        );
        const name = Option.fromUndefinedOr(getNameOfDeclaration(slot)).pipe(
          Option.map((found) => found.getText()),
          Option.getOrElse(() => "value"),
        );
        return `${name}${owner} from ${packageOf(slot.getSourceFile().fileName)}`;
      }),
    );

/**
 * Labels the library destination of an expression, preferring an external type alias and falling
 * back to the receiving slot.
 */
const libraryTargetOf =
  (context: FlowContext) =>
  (expression: Expression, contextual: Type): Option.Option<string> =>
    aliasTarget(context)(contextual).pipe(Option.orElse(() => slotTarget(context)(expression)));

/** Finds the value site that sits inside a node, if any. */
const siteWithin =
  (context: FlowContext) =>
  (node: Node): Option.Option<ValueSite> =>
    Arr.findFirst(context.sites, (site) => contains(node)(site.node));

/** Finds the type alias declaration behind a type's alias symbol. */
const aliasDeclarationOf = (type: Type): Option.Option<Node> =>
  Option.fromUndefinedOr(type.getAliasSymbol()).pipe(
    Option.flatMap((alias) => Arr.findFirst(declarationsOf(alias), isTypeAliasDeclaration)),
  );

/** Finds the value site declared within the type alias a type comes from. */
const aliasSite =
  (context: FlowContext) =>
  (type: Type): Option.Option<ValueSite> =>
    Option.flatMap(aliasDeclarationOf(type), siteWithin(context));

/** Resolves the declared type annotation of the variable or property an expression refers to. */
const annotationAt =
  (checker: Checker) =>
  (expression: Expression): Option.Option<TypeNode> =>
    symbolAt(checker)(expression).pipe(
      Option.flatMap((symbol) => Option.fromUndefinedOr(symbol.valueDeclaration)),
      Option.flatMap((handle) => Option.fromUndefinedOr(handle.resolve())),
      Option.flatMap(annotationOf),
    );

/**
 * Finds the value site behind an expression's type annotation, either inside the annotation or
 * through the alias it names.
 */
const annotationSite =
  (context: FlowContext) =>
  (expression: Expression): Option.Option<ValueSite> =>
    annotationAt(context.checker)(expression).pipe(
      Option.flatMap((annotation) =>
        siteWithin(context)(annotation).pipe(
          Option.orElse(() => aliasSite(context)(context.checker.getTypeFromTypeNode(annotation))),
        ),
      ),
    );

/**
 * Finds the local value site that defines the values an expression carries, by its type alias or
 * its annotation.
 */
const siteBehind =
  (context: FlowContext) =>
  (expression: Expression): Option.Option<ValueSite> =>
    aliasSite(context)(context.checker.getTypeAtLocation(expression)).pipe(
      Option.orElse(() => annotationSite(context)(expression)),
    );

/**
 * Recognizes the expressions that can carry a named value set into a call or slot: identifiers and
 * property or element accesses.
 */
const isFlowSource = (node: Node): node is Expression =>
  isIdentifier(node) || isPropertyAccessExpression(node) || isElementAccessExpression(node);

/**
 * Traces one expression to a flow when its local value set fits within the finite vocabulary of the
 * library slot it reaches.
 */
const flowOf =
  (context: FlowContext) =>
  (expression: Expression): Option.Option<Flow> =>
    Option.fromUndefinedOr(context.checker.getContextualType(expression)).pipe(
      Option.flatMap((contextual) =>
        Option.all([
          vocabularyOf(context.checker)(contextual),
          libraryTargetOf(context)(expression, contextual),
        ]),
      ),
      Option.flatMap(([vocabulary, target]) =>
        siteBehind(context)(expression).pipe(
          Option.filter((site) => isSubsetOf(site.values, vocabulary.values)),
          Option.map((site) => ({ site, target })),
        ),
      ),
    );

/** Collects every flow of a local value set into a dependency within one source file. */
export const flowsIn =
  (context: FlowContext) =>
  (sourceFile: SourceFile): readonly Flow[] =>
    Arr.getSomes(
      pipe(
        descendantsOf(sourceFile),
        Arr.filter((node) => isFlowSource(node)),
        Arr.map((node) => flowOf(context)(node)),
      ),
    );
