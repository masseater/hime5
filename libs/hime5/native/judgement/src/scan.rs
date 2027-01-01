use std::fmt;

use hime5_facts::{
    Candidate, Concept, ConceptValues, OwnedValue, Owner, OwnerScan, Place, Rule, is_subset,
    same_values,
};
use rustc_hash::{FxHashMap, FxHashSet};
use serde::Serialize;

use super::finding::Finding;

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Relation {
    Equal,
    Subset,
    Extension,
}

impl fmt::Display for Relation {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.serialize(formatter)
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Holding<'facts> {
    pub concept: &'facts Concept,
    pub values: &'facts [OwnedValue],
}

#[derive(Debug)]
pub struct Scan<'facts> {
    pub concepts: Vec<&'facts Concept>,
    pub owners: Vec<&'facts Owner>,
    pub candidates: Vec<&'facts Candidate>,
    projects: Vec<&'facts OwnerScan>,
    packages: FxHashSet<&'facts str>,
}

pub trait Keyed {
    fn concept(&self) -> &Concept;
}

impl Keyed for Concept {
    fn concept(&self) -> &Concept {
        self
    }
}

impl Keyed for Owner {
    fn concept(&self) -> &Concept {
        &self.concept
    }
}

impl Keyed for Candidate {
    fn concept(&self) -> &Concept {
        &self.concept
    }
}

fn unique<'facts, Item: Keyed + 'facts>(
    items: impl Iterator<Item = &'facts Item>,
) -> Vec<&'facts Item> {
    let mut seen = FxHashSet::default();
    items
        .filter(|item| seen.insert(&*item.concept().key))
        .collect()
}

impl<'facts> Scan<'facts> {
    pub fn new(projects: impl Iterator<Item = &'facts OwnerScan>) -> Self {
        let projects: Vec<_> = projects.collect();
        let scans = || projects.iter().copied();
        let found = || scans().flat_map(|scan| &scan.concepts);
        let mut concepts = unique(found());
        concepts.sort_by_key(|concept| !concept.upstream);
        let packages: FxHashSet<&str> = scans()
            .flat_map(|scan| &scan.packages)
            .map(String::as_str)
            .collect();
        let mut owners = unique(scans().flat_map(|scan| &scan.owners));
        owners.retain(|Owner { concept, .. }| !is_published_copy(concept, &packages));
        let candidates = unique(scans().flat_map(|scan| &scan.distinct_candidates));
        Scan {
            concepts,
            owners,
            candidates,
            projects,
            packages,
        }
    }

    pub fn holdings(&self) -> Vec<Holding<'facts>> {
        let owned = self.owners.iter().map(
            |Owner {
                 concept, values, ..
             }| (concept, values),
        );
        let held = self
            .projects
            .iter()
            .flat_map(|project| &project.value_holders)
            .map(|ConceptValues { concept, values }| (concept, values));
        let mut seen = FxHashSet::default();
        owned
            .chain(held)
            .filter(|(concept, _)| seen.insert(&*concept.key))
            .map(|(concept, values)| Holding { concept, values })
            .collect()
    }

    pub fn findings(&self, excused: &FxHashSet<&Place>) -> Vec<Finding<'facts>> {
        let mut findings = self.conflicts();
        if !self.candidates.is_empty() {
            findings.extend(self.needless_distinct_tags(&self.holdings(), excused));
        }
        findings
    }

    fn conflicts(&self) -> Vec<Finding<'facts>> {
        let mut earlier: FxHashMap<&str, Vec<&Concept>> = FxHashMap::default();
        let mut findings = Vec::new();
        for &concept in &self.concepts {
            let same = earlier.entry(&concept.id).or_default();
            let first = same
                .iter()
                .find(|other| !is_published_copy(other, &self.packages));
            if let Some(first) = first
                && !concept.upstream
            {
                let message = format!(
                    "The concept {} is already defined at {}.",
                    concept.id,
                    first.place.line_text()
                );
                findings.push(finding(concept, message));
            }
            same.push(concept);
        }
        findings
    }

    fn needless_distinct_tags(
        &self,
        holdings: &[Holding<'facts>],
        excused: &FxHashSet<&Place>,
    ) -> Vec<Finding<'facts>> {
        self.candidates
            .iter()
            .filter(|candidate| {
                !excused.contains(&candidate.concept.place)
                    && !holdings
                        .iter()
                        .any(|holding| relation_of(candidate, holding).is_some())
            })
            .map(|Candidate { concept, .. }| needless_distinct(&concept.place, &concept.name))
            .collect()
    }
}

pub fn needless_distinct<'facts>(place: &'facts Place, name: &str) -> Finding<'facts> {
    let message = format!(
        "@hime5-distinct is unnecessary on {name} because its values do not overlap any other owner."
    );
    Finding::new(place, Rule::OwnerAnnotation, message)
}

fn finding(concept: &Concept, message: String) -> Finding<'_> {
    Finding::new(&concept.place, Rule::OwnerAnnotation, message)
}

fn is_published_copy(concept: &Concept, packages: &FxHashSet<&str>) -> bool {
    concept.upstream
        && concept
            .package
            .as_deref()
            .is_some_and(|name| packages.contains(name))
}

pub fn relation_of(candidate: &Candidate, holding: &Holding<'_>) -> Option<Relation> {
    if holding.concept.key == candidate.concept.key {
        None
    } else if same_values(&candidate.values, holding.values) {
        Some(Relation::Equal)
    } else if is_subset(&candidate.values, holding.values) {
        Some(Relation::Subset)
    } else {
        is_subset(holding.values, &candidate.values).then_some(Relation::Extension)
    }
}
