import { isInterfaceDeclaration, isTypeAliasDeclaration } from "@r_masseater/repo-kit/compiler";
import type {
  Checker,
  Expression,
  Node,
  Program,
  SourceFile,
  Type,
} from "@r_masseater/repo-kit/compiler";
import { CANDIDATE_LIMIT, problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { isObjectType } from "@r_masseater/repo-kit/project";
import { declarationsOf, isExternalDeclaration, symbolAt } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, pipe } from "effect";

import { describeSlot, flowSourcesIn } from "./flows.ts";
import { sameProperty } from "./property-match.ts";
import type { OpenTypeIds } from "./property-match.ts";
import { annotationOf, slotOf } from "./slots.ts";

/** @hime5 hime5.shape-flows.shape-flow */
export interface ShapeFlow {
  readonly declaration: Node;
  readonly target: string;
}

/** @hime5 hime5.shape-flows.shape-flow-context */
export interface ShapeFlowContext {
  readonly checker: Checker;
  readonly program: Program;
  readonly open: OpenTypeIds;
  readonly minimumProperties: number;
}

const shapeDeclarationOf =
  (checker: Checker) =>
  (expression: Expression): Option.Option<Node> => {
    const type = checker.getTypeAtLocation(expression);
    const fromSymbol = Option.fromUndefinedOr(type.getSymbol()).pipe(
      Option.flatMap((symbol) =>
        Arr.findFirst(
          declarationsOf(symbol),
          (decl) => isInterfaceDeclaration(decl) || isTypeAliasDeclaration(decl),
        ),
      ),
    );
    if (Option.isSome(fromSymbol)) {
      return fromSymbol;
    }
    const fromAlias = Option.fromUndefinedOr(type.getAliasSymbol()).pipe(
      Option.flatMap((alias) => Arr.findFirst(declarationsOf(alias), isTypeAliasDeclaration)),
    );
    if (Option.isSome(fromAlias)) {
      return fromAlias;
    }
    return symbolAt(checker)(expression).pipe(
      Option.flatMap((symbol) => Option.fromUndefinedOr(symbol.valueDeclaration)),
      Option.flatMap((handle) => Option.fromUndefinedOr(handle.resolve())),
      Option.flatMap(annotationOf),
      Option.flatMap((annotation) =>
        Option.fromUndefinedOr(checker.getTypeFromTypeNode(annotation).getAliasSymbol()).pipe(
          Option.flatMap((alias) => Arr.findFirst(declarationsOf(alias), isTypeAliasDeclaration)),
        ),
      ),
    );
  };

const matchesSlotShape =
  ({ checker, open, minimumProperties }: ShapeFlowContext) =>
  (localType: Type, slotType: Type): boolean => {
    if (!isObjectType(checker)(localType) || !isObjectType(checker)(slotType)) {
      return false;
    }
    const locals = checker.getPropertiesOfType(localType);
    if (locals.length < minimumProperties) {
      return false;
    }
    return pipe(
      Arr.zip(locals, checker.getTypeOfSymbol(locals)),
      Arr.every(([local, localPropType]) =>
        Option.fromUndefinedOr(checker.getPropertyOfType(slotType, local.name)).pipe(
          Option.exists((libraryProp) =>
            sameProperty({ checker, open })(localPropType, libraryProp),
          ),
        ),
      ),
    );
  };

const flowOf =
  (context: ShapeFlowContext) =>
  (expression: Expression): Option.Option<ShapeFlow> =>
    slotOf(context.checker)(expression).pipe(
      Option.filter((slot) => isExternalDeclaration(context.program)(slot)),
      Option.flatMap((slot) => {
        const slotType = context.checker.getTypeAtLocation(slot);
        const localType = context.checker.getTypeAtLocation(expression);
        if (!matchesSlotShape(context)(localType, slotType)) {
          return Option.none();
        }
        return shapeDeclarationOf(context.checker)(expression).pipe(
          Option.map((declaration) => ({ declaration, target: describeSlot(slot) })),
        );
      }),
    );

export const shapeFlowsIn =
  (context: ShapeFlowContext) =>
  (sourceFile: SourceFile): readonly ShapeFlow[] => {
    const sources = flowSourcesIn(sourceFile);
    const flow = flowOf(context);
    return Arr.getSomes(pipe(sources, Arr.map(flow)));
  };

export const flowProblemOf = (node: Node, flows: readonly ShapeFlow[]): Option.Option<Problem> =>
  Option.liftPredicate(
    pipe(
      flows,
      Arr.filter((flow) => flow.declaration === node),
      Arr.map((flow) => flow.target),
      Arr.dedupe,
    ),
    Arr.isReadonlyArrayNonEmpty,
  ).pipe(
    Option.map((targets) =>
      problemAt({
        rule: "library-shape",
        message: `This shape copies ${Arr.join(Arr.take(targets, CANDIDATE_LIMIT), ", ")}. Derive it from the library type instead of copying its properties.`,
      })(node),
    ),
  );
