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

/** @hime5 hime5.flows.flow */
export interface Flow {
  readonly site: ValueSite;
  readonly target: string;
}

/** @hime5 hime5.flows.flow-context */
export interface FlowContext {
  readonly checker: Checker;
  readonly program: Program;
  readonly sites: readonly ValueSite[];
}

/** @hime5 hime5.flows.module-prefix */
const MODULE_PREFIX = '".';

const stripModulePrefix = (name: string): string => {
  if (!Str.startsWith('"')(name) || !Str.includes(MODULE_PREFIX)(name)) {
    return name;
  }
  const [, ...after] = Str.split(MODULE_PREFIX)(name);
  return Arr.join(after, MODULE_PREFIX);
};

const externalDeclarationOf =
  (context: FlowContext) =>
  (symbol: TypeSymbol): Option.Option<Declaration> =>
    Arr.findFirst(declarationsOf(symbol), (declaration) =>
      isExternalDeclaration(context.program)(declaration),
    );

const aliasTarget =
  (context: FlowContext) =>
  (type: Type): Option.Option<string> =>
    Option.fromUndefinedOr(type.getAliasSymbol()).pipe(
      Option.flatMap((alias) =>
        externalDeclarationOf(context)(alias).pipe(
          Option.map(
            (declaration) =>
              `${stripModulePrefix(context.checker.getFullyQualifiedName(alias))} from ${packageOf(declaration.getSourceFile().fileName)}`,
          ),
        ),
      ),
    );

const isNamedContainer = (
  node: Node,
): node is SignatureDeclaration | InterfaceDeclaration | ClassDeclaration =>
  isSignatureDeclaration(node) || isInterfaceDeclaration(node) || isClassDeclaration(node);

export const describeSlot = (slot: Declaration): string => {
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
};

const slotTarget =
  (context: FlowContext) =>
  (expression: Expression): Option.Option<string> =>
    slotOf(context.checker)(expression).pipe(
      Option.filter((slot) => isExternalDeclaration(context.program)(slot)),
      Option.filter((slot) =>
        Option.isSome(vocabularyOf(context.checker)(context.checker.getTypeAtLocation(slot))),
      ),
      Option.map(describeSlot),
    );

const libraryTargetOf =
  (context: FlowContext) =>
  (expression: Expression, contextual: Type): Option.Option<string> =>
    aliasTarget(context)(contextual).pipe(Option.orElse(() => slotTarget(context)(expression)));

const siteWithin =
  (context: FlowContext) =>
  (node: Node): Option.Option<ValueSite> =>
    Arr.findFirst(context.sites, (site) => contains(node)(site.node));

const aliasDeclarationOf = (type: Type): Option.Option<Node> =>
  Option.fromUndefinedOr(type.getAliasSymbol()).pipe(
    Option.flatMap((alias) => Arr.findFirst(declarationsOf(alias), isTypeAliasDeclaration)),
  );

const aliasSite =
  (context: FlowContext) =>
  (type: Type): Option.Option<ValueSite> =>
    Option.flatMap(aliasDeclarationOf(type), siteWithin(context));

const annotationAt =
  (checker: Checker) =>
  (expression: Expression): Option.Option<TypeNode> =>
    symbolAt(checker)(expression).pipe(
      Option.flatMap((symbol) => Option.fromUndefinedOr(symbol.valueDeclaration)),
      Option.flatMap((handle) => Option.fromUndefinedOr(handle.resolve())),
      Option.flatMap(annotationOf),
    );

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

const siteBehind =
  (context: FlowContext) =>
  (expression: Expression): Option.Option<ValueSite> =>
    aliasSite(context)(context.checker.getTypeAtLocation(expression)).pipe(
      Option.orElse(() => annotationSite(context)(expression)),
    );

export const isFlowSource = (node: Node): node is Expression =>
  isIdentifier(node) || isPropertyAccessExpression(node) || isElementAccessExpression(node);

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

export const flowSourcesIn = (sourceFile: SourceFile): readonly Expression[] =>
  pipe(descendantsOf(sourceFile), Arr.filter(isFlowSource));

export const flowsIn =
  (context: FlowContext) =>
  (sourceFile: SourceFile): readonly Flow[] => {
    const sources = flowSourcesIn(sourceFile);
    const flow = flowOf(context);
    return Arr.getSomes(pipe(sources, Arr.map(flow)));
  };
