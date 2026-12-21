import { valueKey } from "@r_masseater/repo-kit/values";
import { Array as Arr, Option, Order, pipe } from "effect";

import { hasStringValue } from "#/check-concepts/index.ts";
import { MINIMUM_SHARED_PROPERTIES, sharedShapeProperties } from "#/concept-report.ts";
import type {
  ClusterConcept,
  ConceptClusters,
  ConceptDefinition,
  EqualValuesCluster,
  SimilarShapeCluster,
  SimilarShapePair,
} from "#/concept-report.ts";

/** @hime5 hime5.list-clusters.minimum-cluster-size */
const MINIMUM_CLUSTER_SIZE = 2;

/** @hime5 hime5.list-clusters.single-value */
const SINGLE_VALUE = 1;

/** @hime5 hime5.list-clusters.next-offset */
const NEXT_OFFSET = 1;

const toClusterConcept = (concept: ConceptDefinition): ClusterConcept => ({
  conceptId: concept.conceptId,
  name: concept.name,
  package: concept.package,
  location: concept.location,
});

const byConceptId = Order.mapInput(Order.String, (concept: ClusterConcept) => concept.conceptId);

const firstConceptIdOf = (concepts: readonly ClusterConcept[]): string =>
  Arr.head(concepts).pipe(
    Option.map((concept) => concept.conceptId),
    Option.getOrElse(() => ""),
  );

const equalClusterOrder = Order.mapInput(Order.String, (cluster: EqualValuesCluster) =>
  firstConceptIdOf(cluster.concepts),
);

const shapeClusterOrder = Order.mapInput(Order.String, (cluster: SimilarShapeCluster) =>
  firstConceptIdOf(cluster.concepts),
);

const canonicalValueSetKey = (concept: ConceptDefinition): string => {
  const keys = pipe(
    concept.values,
    Arr.map((value) => valueKey(value)),
  );
  return Arr.join(Arr.sort(keys, Order.String), "\0");
};

const groupByValueKey = (
  concepts: readonly ConceptDefinition[],
): ReadonlyMap<string, readonly ConceptDefinition[]> => {
  const groups = new Map<string, ConceptDefinition[]>();
  const finite = pipe(
    concepts,
    Arr.filter(
      (concept) =>
        concept.values.length >= MINIMUM_CLUSTER_SIZE ||
        (concept.values.length === SINGLE_VALUE && hasStringValue(concept.values)),
    ),
  );
  for (const concept of finite) {
    const key = canonicalValueSetKey(concept);
    Option.match(Option.fromUndefinedOr(groups.get(key)), {
      onNone: () => {
        groups.set(key, [concept]);
      },
      onSome: (group) => {
        group.push(concept);
      },
    });
  }
  return groups;
};

const equalClusterFrom = (
  members: readonly ConceptDefinition[],
): Option.Option<EqualValuesCluster> => {
  const distinctIds = Arr.dedupe(
    pipe(
      members,
      Arr.map((member) => member.conceptId),
    ),
  );
  return Arr.head(members).pipe(
    Option.filter(() => distinctIds.length >= MINIMUM_CLUSTER_SIZE),
    Option.map((first) => ({
      values: first.values,
      concepts: Arr.sort(pipe(members, Arr.map(toClusterConcept)), byConceptId),
    })),
  );
};

const equalValuesClustersOf = (
  concepts: readonly ConceptDefinition[],
): readonly EqualValuesCluster[] => {
  const groups = groupByValueKey(concepts);
  const clusters = Arr.getSomes(pipe([...groups.values()], Arr.map(equalClusterFrom)));
  return Arr.sort(clusters, equalClusterOrder);
};

const intersectionOf = (lists: readonly (readonly string[])[]): readonly string[] =>
  Option.match(Arr.head(lists), {
    onNone: (): readonly string[] => [],
    onSome: (head) => {
      const rest = Arr.drop(lists, NEXT_OFFSET);
      return Arr.sort(
        pipe(
          head,
          Arr.filter((item) =>
            pipe(
              rest,
              Arr.every((list) => list.includes(item)),
            ),
          ),
        ),
        Order.String,
      );
    },
  });

const adjacencyOf = (
  edges: readonly SimilarShapePair[],
): ReadonlyMap<string, ReadonlySet<string>> => {
  const directed = pipe(
    edges,
    Arr.flatMap((edge): readonly (readonly [string, string])[] => [
      [edge.left, edge.right],
      [edge.right, edge.left],
    ]),
  );
  const adjacency = new Map<string, Set<string>>();
  for (const [from, to] of directed) {
    Option.match(Option.fromUndefinedOr(adjacency.get(from)), {
      onNone: () => {
        adjacency.set(from, new Set([to]));
      },
      onSome: (neighbors) => {
        neighbors.add(to);
      },
    });
  }
  return adjacency;
};

const stepComponent = (
  adjacency: ReadonlyMap<string, ReadonlySet<string>>,
  frontier: readonly string[],
  seen: ReadonlySet<string>,
): readonly string[] => {
  const next = pipe(
    frontier,
    Arr.flatMap((id) => [...(adjacency.get(id) ?? [])]),
    Arr.filter((neighbor) => !seen.has(neighbor)),
    Arr.dedupe,
  );
  if (!Arr.isReadonlyArrayNonEmpty(next)) {
    return [...seen];
  }
  return stepComponent(adjacency, next, new Set([...seen, ...next]));
};

const componentIdsOf = (
  adjacency: ReadonlyMap<string, ReadonlySet<string>>,
): readonly (readonly string[])[] => {
  const visited = new Set<string>();
  const groups: (readonly string[])[] = [];
  for (const startId of adjacency.keys()) {
    if (!visited.has(startId)) {
      const group = stepComponent(adjacency, [startId], new Set([startId]));
      for (const id of group) {
        visited.add(id);
      }
      groups.push(group);
    }
  }
  return groups;
};

const connectedComponents = (
  nodes: readonly ConceptDefinition[],
  edges: readonly SimilarShapePair[],
): readonly (readonly ConceptDefinition[])[] => {
  const byId = new Map(
    pipe(
      nodes,
      Arr.map((node) => [node.conceptId, node] as const),
    ),
  );
  const resolveGroup = (ids: readonly string[]): readonly ConceptDefinition[] =>
    Arr.getSomes(
      pipe(
        ids,
        Arr.map((id) => Option.fromUndefinedOr(byId.get(id))),
      ),
    );
  return pipe(
    componentIdsOf(adjacencyOf(edges)),
    Arr.map(resolveGroup),
    Arr.filter((members) => members.length >= MINIMUM_CLUSTER_SIZE),
  );
};

const pairOrder = Order.combine(
  Order.mapInput(Order.String, (pair: SimilarShapePair) => pair.left),
  Order.mapInput(Order.String, (pair: SimilarShapePair) => pair.right),
);

const shapePairsOf = (shaped: readonly ConceptDefinition[]): readonly SimilarShapePair[] =>
  pipe(
    shaped,
    Arr.flatMap((left, index) =>
      pipe(
        Arr.drop(shaped, index + NEXT_OFFSET),
        Arr.flatMap((right) =>
          sharedShapeProperties(left.properties, right.properties).pipe(
            Option.map((sharedProperties): SimilarShapePair => ({
              left: left.conceptId,
              right: right.conceptId,
              sharedProperties,
            })),
            Option.toArray,
          ),
        ),
      ),
    ),
  );

const buildShapeCluster =
  (pairs: readonly SimilarShapePair[]) =>
  (component: readonly ConceptDefinition[]): SimilarShapeCluster => {
    const ids = new Set(
      pipe(
        component,
        Arr.map((item) => item.conceptId),
      ),
    );
    const clusterPairs = Arr.sort(
      pipe(
        pairs,
        Arr.filter((pair) => ids.has(pair.left) && ids.has(pair.right)),
      ),
      pairOrder,
    );
    const properties = pipe(
      component,
      Arr.map((item) => item.properties),
    );
    return {
      concepts: Arr.sort(pipe(component, Arr.map(toClusterConcept)), byConceptId),
      sharedProperties: intersectionOf(properties),
      pairs: clusterPairs,
    };
  };

const similarShapeClustersOf = (
  concepts: readonly ConceptDefinition[],
): readonly SimilarShapeCluster[] => {
  const shaped = pipe(
    concepts,
    Arr.filter((concept) => concept.properties.length >= MINIMUM_SHARED_PROPERTIES),
  );
  const pairs = shapePairsOf(shaped);
  const clusters = pipe(connectedComponents(shaped, pairs), Arr.map(buildShapeCluster(pairs)));
  return Arr.sort(clusters, shapeClusterOrder);
};

export const clustersOf = (concepts: readonly ConceptDefinition[]): ConceptClusters => ({
  equalValues: equalValuesClustersOf(concepts),
  similarShapes: similarShapeClustersOf(concepts),
});
