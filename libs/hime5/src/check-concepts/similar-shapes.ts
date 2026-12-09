import type {
  Checker,
  Node,
  Type,
  TypeSymbol,
  VariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import { isObjectType, mentions, openWorkspace, withProject } from "@r_masseater/repo-kit/project";
import type { Project } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { declarationsOf, descendantsOf, lineOf } from "@r_masseater/repo-kit/syntax";
import { schemaTypeOf } from "@r_masseater/repo-kit/values";
import { Array as Arr, Effect, Option, Order, pipe } from "effect";

import { annotationsOf, isModuleConst, isModuleType, OWNER_TAG } from "./concept-tags.ts";
import { TEST_FILE } from "./name-lists.ts";
import type { Concept } from "./owners.ts";
import { isDerivedType } from "./type-derivation.ts";
import type { ModuleType } from "./type-derivation.ts";

/** @hime5 hime5.similar-shapes.shape-declaration */
type ShapeDeclaration = ModuleType | VariableDeclaration;

/** @hime5 hime5.similar-shapes.type-shape */
interface TypeShape extends Pick<Concept, "conceptId" | "key" | "file" | "line"> {
  readonly properties: readonly string[];
}

/** @hime5 hime5.similar-shapes.similar-pair */
interface SimilarPair {
  readonly left: TypeShape;
  readonly right: TypeShape;
  readonly shared: readonly string[];
}

/** @hime5 hime5.similar-shapes.minimum-shared */
const MINIMUM_SHARED = 3;

/** @hime5 hime5.similar-shapes.next-index */
const NEXT = 1;

/** @hime5 hime5.similar-shapes.minimum-overlap */
const MINIMUM_OVERLAP = 0.75;

const isInside =
  (node: Node) =>
  (symbol: TypeSymbol): boolean =>
    pipe(
      declarationsOf(symbol),
      Arr.some(
        (declaration) =>
          declaration.getSourceFile().fileName === node.getSourceFile().fileName &&
          declaration.pos >= node.pos &&
          declaration.end <= node.end,
      ),
    );

const ownPropertiesOf =
  (checker: Checker) =>
  (node: ShapeDeclaration, shapeType: Type): readonly string[] => {
    const symbols = pipe(checker.getPropertiesOfType(shapeType), Arr.filter(isInside(node)));
    if (symbols.length < MINIMUM_SHARED) {
      return [];
    }
    const properties = pipe(
      Arr.zip(symbols, checker.getTypeOfSymbol(symbols)),
      Arr.map(([symbol, type]) => `${symbol.name}: ${checker.typeToString(type, node)}`),
    );
    return Arr.sort(properties, Order.String);
  };

const shapeTypeOf =
  (project: Project) =>
  (node: Node): Option.Option<readonly [ShapeDeclaration, Type]> => {
    if (isModuleType(node)) {
      if (isDerivedType(project.checker, project.program)(node)) {
        return Option.none();
      }
      return Option.some([node, project.checker.getTypeAtLocation(node.name)] as const);
    }
    if (!isModuleConst(node)) {
      return Option.none();
    }
    return schemaTypeOf(project.checker)(project.checker.getTypeAtLocation(node.name)).pipe(
      Option.filter(isObjectType(project.checker)),
      Option.map((shapeType) => [node, shapeType] as const),
    );
  };

const shapeOf =
  (checker: Checker) =>
  ([node, shapeType]: readonly [ShapeDeclaration, Type]): Option.Option<TypeShape> =>
    Option.gen(function* shapeOfType() {
      const tag = yield* Arr.head(annotationsOf(node));
      const { conceptId } = tag;
      const properties = ownPropertiesOf(checker)(node, shapeType);
      if (conceptId === "" || properties.length < MINIMUM_SHARED) {
        return yield* Option.none();
      }
      const file = node.getSourceFile().fileName;
      return {
        conceptId,
        key: `${file}#${node.name.getText()}`,
        file,
        line: lineOf(node),
        properties,
      };
    });

const shapesIn = (project: Project): readonly TypeShape[] =>
  pipe(
    project.sourceFiles,
    Arr.filter((sourceFile) => !TEST_FILE.test(sourceFile.fileName)),
    Arr.flatMap((sourceFile) => descendantsOf(sourceFile)),
    Arr.flatMap((node) => Option.toArray(shapeTypeOf(project)(node))),
    Arr.flatMap((entry) => Option.toArray(shapeOf(project.checker)(entry))),
  );

const pairOf = (left: TypeShape, right: TypeShape): Option.Option<SimilarPair> => {
  const rightProperties: ReadonlySet<string> = new Set(right.properties);
  const shared = pipe(
    left.properties,
    Arr.filter((property) => rightProperties.has(property)),
  );
  const union = left.properties.length + right.properties.length - shared.length;
  const smaller = Math.min(left.properties.length, right.properties.length);
  if (shared.length < MINIMUM_SHARED) {
    return Option.none();
  }
  if (shared.length < smaller && shared.length / union < MINIMUM_OVERLAP) {
    return Option.none();
  }
  return Option.some({ left, right, shared });
};

const pairsOf = (shapes: readonly TypeShape[]): readonly SimilarPair[] =>
  pipe(
    shapes,
    Arr.flatMap((left, index) =>
      pipe(
        Arr.drop(shapes, index + NEXT),
        Arr.flatMap((right) => Option.toArray(pairOf(left, right))),
      ),
    ),
  );

const pairOrder = Order.combine(
  Order.mapInput(Order.Number, (pair: SimilarPair) => -pair.shared.length),
  Order.mapInput(Order.String, (pair: SimilarPair) => pair.left.key),
);

const byKey = Order.mapInput(Order.String, (shape: TypeShape) => shape.key);

const describePair =
  (relative: (file: string) => string) =>
  ({ left, right, shared }: SimilarPair): string =>
    `${left.conceptId} (${relative(left.file)}:${String(left.line)}) ~ ${right.conceptId} (${relative(right.file)}:${String(right.line)}): ${Arr.join(shared, "; ")}`;

export const similarShapes = Effect.fn("similarShapes")(function* similarShapes(root: string) {
  const files = yield* RepositoryFiles;
  const { workspace, configPaths } = yield* openWorkspace(root);
  const tagged = yield* pipe(
    configPaths,
    Effect.filter(mentions(`@${OWNER_TAG}`)(workspace.compiler)),
  );
  const found = yield* Effect.forEach(
    tagged,
    (configPath) =>
      withProject(workspace)(configPath)((project) => Effect.sync(() => shapesIn(project))),
    { concurrency: 1 },
  );
  const shapes = pipe(
    Arr.getSomes(found),
    Arr.flatten,
    Arr.dedupeWith((left, right) => left.key === right.key),
  );
  const pairs = pairsOf(Arr.sort(shapes, byKey));
  return pipe(
    Arr.sort(pairs, pairOrder),
    Arr.map(describePair((file) => files.relative(root, file))),
  );
}, Effect.scoped);
