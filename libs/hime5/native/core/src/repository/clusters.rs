use std::cmp::Ordering;
use std::fmt;

use rustc_hash::FxHashMap;
use serde::{Serialize, Serializer};

use super::finding::{Place, compare_places};
use crate::facts::{Concept, ConceptDetail};
use crate::strings;
use crate::value::{OwnedValue, Value};

const FEWEST_SHARED: usize = 3;

#[derive(Clone, Copy, Debug)]
pub struct Location<'facts> {
    file: &'facts str,
    line: usize,
    column: usize,
}

impl fmt::Display for Location<'_> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}:{}:{}", self.file, self.line, self.column)
    }
}

impl Serialize for Location<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

impl<'facts> Location<'facts> {
    #[must_use]
    pub const fn new(file: &'facts str, line: usize, column: usize) -> Self {
        Location { file, line, column }
    }

    const fn place(&self) -> Place<'facts> {
        (self.file, self.line, self.column)
    }
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct Member<'facts> {
    #[serde(rename = "conceptId")]
    pub id: &'facts str,
    pub name: &'facts str,
    pub package: Option<&'facts str>,
    pub location: Location<'facts>,
}

impl<'facts> From<&'facts Concept> for Member<'facts> {
    fn from(concept: &'facts Concept) -> Self {
        Member {
            id: &concept.id,
            name: &concept.name,
            package: concept.package.as_deref(),
            location: Location::new(&concept.file, concept.line, concept.column),
        }
    }
}

#[derive(Debug, Serialize)]
pub struct EqualValues<'facts> {
    pub values: &'facts [OwnedValue],
    pub concepts: Vec<Member<'facts>>,
}

#[derive(Debug, Serialize)]
pub struct SimilarPair<'facts> {
    pub left: &'facts str,
    pub right: &'facts str,
    #[serde(rename = "sharedProperties")]
    pub shared: Vec<&'facts str>,
}

#[derive(Debug, Default, Serialize)]
pub struct SimilarShapes<'facts> {
    pub concepts: Vec<Member<'facts>>,
    #[serde(rename = "sharedProperties")]
    pub shared: Vec<&'facts str>,
    pub pairs: Vec<SimilarPair<'facts>>,
}

#[derive(Debug)]
pub struct Definition<'facts> {
    member: Member<'facts>,
    values: &'facts [OwnedValue],
    properties: &'facts [String],
}

pub fn definitions<'facts>(
    details: impl Iterator<Item = &'facts ConceptDetail>,
) -> Vec<Definition<'facts>> {
    let mut places: FxHashMap<&str, usize> = FxHashMap::default();
    let mut found: Vec<Definition<'_>> = Vec::new();
    for detail in details {
        let member = Member::from(&detail.concept);
        let place = *places.entry(&detail.concept.key).or_insert(found.len());
        if let Some(Definition { member: first, .. }) = found.get_mut(place) {
            first.package = first.package.or(member.package);
        } else {
            found.push(Definition {
                member,
                values: &detail.values,
                properties: &detail.properties,
            });
        }
    }
    found.sort_by(|left, right| compare(&left.member, &right.member));
    found
}

pub fn compare(left: &Member<'_>, right: &Member<'_>) -> Ordering {
    strings::compare(left.id, right.id)
        .then_with(|| compare_places(left.location.place(), right.location.place()))
}

pub fn equal_values<'facts>(definitions: &[Definition<'facts>]) -> Vec<EqualValues<'facts>> {
    let mut places: FxHashMap<Vec<Value<'_>>, usize> = FxHashMap::default();
    let mut found: Vec<EqualValues<'_>> = Vec::new();
    for definition in definitions.iter().filter(|found| found.values.len() > 1) {
        let mut key: Vec<_> = definition.values.iter().map(OwnedValue::borrowed).collect();
        key.sort_unstable();
        let place = *places.entry(key).or_insert(found.len());
        if place == found.len() {
            found.push(EqualValues {
                values: definition.values,
                concepts: Vec::new(),
            });
        }
        found[place].concepts.push(definition.member);
    }
    found.retain(|EqualValues { concepts, .. }| {
        concepts.iter().any(|member| member.id != concepts[0].id)
    });
    found
}

fn holds(sorted: &[String], property: &str) -> bool {
    sorted
        .binary_search_by(|held| strings::compare(held, property))
        .is_ok()
}

fn are_similar(left: usize, right: usize, shared: usize) -> bool {
    let all = left + right - shared;
    shared >= FEWEST_SHARED && (shared >= left.min(right) || 4 * shared >= 3 * all)
}

fn similar_indices(shaped: &[&Definition<'_>]) -> Vec<(usize, usize)> {
    let mut holders: FxHashMap<&str, Vec<usize>> = FxHashMap::default();
    let mut counts = vec![0; shaped.len()];
    let mut pairs = Vec::new();
    for (right, definition) in shaped.iter().enumerate() {
        let mut touched = Vec::new();
        for property in definition.properties {
            let earlier = holders.entry(property).or_default();
            for &left in earlier.iter() {
                if counts[left] == 0 {
                    touched.push(left);
                }
                counts[left] += 1;
            }
            earlier.push(right);
        }
        for left in touched {
            let shared = std::mem::take(&mut counts[left]);
            let earlier = shaped[left];
            let sizes = (earlier.properties.len(), definition.properties.len());
            if earlier.member.id != definition.member.id && are_similar(sizes.0, sizes.1, shared) {
                pairs.push((left, right));
            }
        }
    }
    pairs.sort_unstable();
    pairs
}

struct Groups(Vec<usize>);

impl Groups {
    fn first(&self, mut node: usize) -> usize {
        while self.0[node] != node {
            node = self.0[node];
        }
        node
    }

    fn join(&mut self, left: usize, right: usize) {
        let (left, right) = (self.first(left), self.first(right));
        self.0[left.max(right)] = left.min(right);
    }
}

impl<'facts> SimilarShapes<'facts> {
    fn add(&mut self, definition: &Definition<'facts>) {
        if self.concepts.is_empty() {
            self.shared = definition.properties.iter().map(String::as_str).collect();
        } else {
            self.shared
                .retain(|property| holds(definition.properties, property));
        }
        self.concepts.push(definition.member);
    }
}

fn pair_of<'facts>(left: &Definition<'facts>, right: &Definition<'facts>) -> SimilarPair<'facts> {
    let properties = left.properties.iter().map(String::as_str);
    SimilarPair {
        left: left.member.id,
        right: right.member.id,
        shared: properties
            .filter(|property| holds(right.properties, property))
            .collect(),
    }
}

pub fn similar_shapes<'facts>(definitions: &[Definition<'facts>]) -> Vec<SimilarShapes<'facts>> {
    let shaped: Vec<_> = definitions
        .iter()
        .filter(|found| found.properties.len() >= FEWEST_SHARED)
        .collect();
    let pairs = similar_indices(&shaped);
    let mut groups = Groups((0..shaped.len()).collect());
    for &(left, right) in &pairs {
        groups.join(left, right);
    }
    let mut clusters: Vec<SimilarShapes<'_>> = Vec::new();
    clusters.resize_with(shaped.len(), SimilarShapes::default);
    for (index, definition) in shaped.iter().enumerate() {
        clusters[groups.first(index)].add(definition);
    }
    for (left, right) in pairs {
        let cluster = &mut clusters[groups.first(left)];
        cluster.pairs.push(pair_of(shaped[left], shaped[right]));
    }
    clusters.retain(|cluster| cluster.concepts.len() > 1);
    clusters
}

#[cfg(test)]
mod tests {
    use super::{Member, definitions, equal_values, similar_shapes};
    use crate::facts::{Concept, ConceptDetail};
    use crate::value::OwnedValue;

    const ORDER: [&str; 3] = ["id: string", "title: string", "total: number"];
    const PERSON: [&str; 3] = ["age: number", "email: string", "name: string"];

    fn declared(id: &str, file: &str, line: usize) -> ConceptDetail {
        ConceptDetail {
            concept: Concept {
                key: format!("{file}#{line}").into(),
                id: id.into(),
                name: id.into(),
                file: file.into(),
                line,
                column: 1,
                package: None,
                upstream: false,
            },
            values: Vec::new(),
            properties: Vec::new(),
        }
    }

    fn shaped(id: &str, line: usize, properties: [&str; 3]) -> ConceptDetail {
        ConceptDetail {
            properties: properties.map(str::to_owned).into(),
            ..declared(id, "src/a.ts", line)
        }
    }

    fn valued(id: &str, file: &str, line: usize) -> ConceptDetail {
        ConceptDetail {
            values: vec![OwnedValue::Text("a".into()), OwnedValue::Text("b".into())],
            ..declared(id, file, line)
        }
    }

    fn places(members: &[Member<'_>]) -> Vec<String> {
        members
            .iter()
            .map(|Member { id, location, .. }| format!("{id} {location}"))
            .collect()
    }

    #[test]
    fn shows_the_declaration_whose_shape_is_similar_when_two_share_an_id() {
        let details = [
            shaped("shop.order", 1, ORDER),
            shaped("shop.order", 2, PERSON),
            shaped("shop.receipt", 3, ORDER),
        ];
        let clusters = similar_shapes(&definitions(details.iter()));
        assert_eq!(clusters.len(), 1);
        assert_eq!(
            places(&clusters[0].concepts),
            ["shop.order src/a.ts:1:1", "shop.receipt src/a.ts:3:1"]
        );
        assert_eq!(clusters[0].shared, ORDER);
        assert_eq!(clusters[0].pairs.len(), 1);
    }

    #[test]
    fn keeps_apart_the_clusters_of_two_declarations_that_share_an_id() {
        let details = [
            shaped("shop.order", 1, ORDER),
            shaped("shop.order", 2, PERSON),
            shaped("shop.owner", 3, PERSON),
            shaped("shop.receipt", 4, ORDER),
        ];
        let clusters = similar_shapes(&definitions(details.iter()));
        let shared: Vec<_> = clusters.iter().map(|cluster| &cluster.shared).collect();
        assert_eq!(shared, [&ORDER.to_vec(), &PERSON.to_vec()]);
    }

    #[test]
    fn leaves_out_shapes_that_only_one_concept_has() {
        let details = [
            shaped("shop.order", 1, ORDER),
            shaped("shop.order", 2, ORDER),
        ];
        assert!(similar_shapes(&definitions(details.iter())).is_empty());
    }

    #[test]
    fn lists_the_declarations_of_one_id_by_file_line_and_column() {
        let details = [
            valued("shop.sizes", "src/a.ts", 10),
            valued("shop.sizes", "src/a.ts", 9),
            valued("shop.sizes", "src/a-b.ts", 1),
            valued("shop.steps", "src/a.ts", 1),
        ];
        let clusters = equal_values(&definitions(details.iter()));
        assert_eq!(clusters.len(), 1);
        assert_eq!(
            places(&clusters[0].concepts),
            [
                "shop.sizes src/a-b.ts:1:1",
                "shop.sizes src/a.ts:9:1",
                "shop.sizes src/a.ts:10:1",
                "shop.steps src/a.ts:1:1"
            ]
        );
    }
}
