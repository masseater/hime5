use rustc_hash::FxHashSet;
use serde::Serialize;

use super::finding::{self, Finding};
use super::names::RepositoryNames;
use super::overlaps::settle;
use super::scan::Scan;
use super::{duplicates, lists, tag_fixes};
use crate::facts::{Concept, Owner, ProjectFacts, Text, Unowned};
use crate::value::OwnedValue;

#[derive(Debug, Serialize)]
pub struct ConceptEntry<'facts> {
    id: &'facts str,
    name: &'facts str,
    file: &'facts str,
    line: usize,
    column: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    package: Option<&'facts str>,
    upstream: bool,
}

#[derive(Debug, Serialize)]
pub struct OwnerEntry<'facts> {
    #[serde(flatten)]
    concept: ConceptEntry<'facts>,
    values: &'facts [OwnedValue],
    #[serde(rename = "distinctReason", skip_serializing_if = "Option::is_none")]
    distinct_reason: Option<&'facts str>,
}

#[derive(Debug, Serialize)]
pub struct Reading<'facts> {
    pub concepts: Vec<ConceptEntry<'facts>>,
    pub owners: Vec<OwnerEntry<'facts>>,
    pub problems: Vec<Finding<'facts>>,
    pub unread: Vec<&'facts str>,
}

impl<'facts> From<&'facts Concept> for ConceptEntry<'facts> {
    fn from(concept: &'facts Concept) -> Self {
        ConceptEntry {
            id: &concept.id,
            name: &concept.name,
            file: &concept.file,
            line: concept.line,
            column: concept.column,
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
            distinct_reason: owner.distinct_reason.as_deref(),
        }
    }
}

fn unique_sites(sites: Vec<&Unowned>) -> Vec<&Unowned> {
    let mut seen: FxHashSet<(&Text, u32)> = FxHashSet::default();
    sites
        .into_iter()
        .filter(|site| seen.insert((&site.file, site.start)))
        .collect()
}

fn findings<'facts>(
    facts: &'facts [ProjectFacts],
    scan: &Scan<'facts>,
    names: &RepositoryNames<'_>,
) -> Vec<Finding<'facts>> {
    let scanned = facts
        .iter()
        .flat_map(|project| &project.owner_scan.problems);
    let reported = facts.iter().flat_map(|project| &project.problems);
    let mut findings: Vec<Finding<'facts>> = scanned.chain(reported).map(Finding::from).collect();
    findings.extend(scan.findings());
    let settled = settle(&scan.owners, facts);
    findings.extend(settled.findings);
    let sites = unique_sites(settled.unowned);
    findings.extend(duplicates::findings(&sites));
    findings.extend(lists::findings(&sites, facts, names));
    finding::sort(&mut findings);
    tag_fixes::attach(facts, &mut findings);
    findings
}

pub fn read<'facts>(
    facts: &'facts [ProjectFacts],
    names: &RepositoryNames<'_>,
    sources: &'facts [String],
) -> Reading<'facts> {
    let scan = Scan::new(facts.iter().map(|project| &project.owner_scan));
    let problems = findings(facts, &scan, names);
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
    }
}
