use hime5_facts::{Concept, OwnedValue, Owner, Place, ProjectFacts, Rule};
use rustc_hash::FxHashSet;
use serde::Serialize;

use super::finding::Finding;
use super::judge::judge;
use super::names::RepositoryNames;
use super::scan::Scan;

#[derive(Debug, Serialize)]
pub struct ConceptEntry<'facts> {
    id: &'facts str,
    name: &'facts str,
    #[serde(flatten)]
    place: &'facts Place,
    #[serde(skip_serializing_if = "Option::is_none")]
    package: Option<&'facts str>,
    upstream: bool,
}

#[derive(Debug, Serialize)]
pub struct OwnerEntry<'facts> {
    #[serde(flatten)]
    concept: ConceptEntry<'facts>,
    values: &'facts [OwnedValue],
}

#[derive(Debug, Serialize)]
pub struct Reading<'facts> {
    concepts: Vec<ConceptEntry<'facts>>,
    owners: Vec<OwnerEntry<'facts>>,
    problems: Vec<Finding<'facts>>,
    unread: Vec<&'facts str>,
    faults: &'facts [String],
}

impl<'facts> From<&'facts Concept> for ConceptEntry<'facts> {
    fn from(concept: &'facts Concept) -> Self {
        ConceptEntry {
            id: &concept.id,
            name: &concept.name,
            place: &concept.place,
            package: concept.package.as_deref(),
            upstream: concept.upstream,
        }
    }
}

impl<'facts> From<&'facts Owner> for OwnerEntry<'facts> {
    fn from(owner: &'facts Owner) -> Self {
        OwnerEntry {
            concept: (&owner.concept).into(),
            values: &owner.values,
        }
    }
}

#[must_use]
pub fn read<'facts>(
    reported: &'facts [Rule],
    facts: &'facts [ProjectFacts],
    names: &RepositoryNames<'_>,
    sources: &'facts [String],
    faults: &'facts [String],
) -> Reading<'facts> {
    let scan = Scan::new(facts.iter().map(|project| &project.owner_scan));
    let problems = judge(reported, facts, &scan, names).findings;
    let files: FxHashSet<&str> = facts
        .iter()
        .flat_map(|project| &project.files)
        .map(|file| &**file)
        .collect();
    Reading {
        concepts: scan
            .concepts
            .iter()
            .map(|concept| (*concept).into())
            .collect(),
        owners: scan.owners.iter().map(|owner| (*owner).into()).collect(),
        problems,
        unread: sources
            .iter()
            .map(String::as_str)
            .filter(|file| !files.contains(file))
            .collect(),
        faults,
    }
}
