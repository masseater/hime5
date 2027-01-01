use hime5_facts::{Concept, Owner, OwnerScan, Rule};
use rustc_hash::{FxHashMap, FxHashSet};

use super::finding::Finding;

#[derive(Debug)]
pub struct Scan<'facts> {
    pub concepts: Vec<&'facts Concept>,
    pub owners: Vec<&'facts Owner>,
    packages: FxHashSet<&'facts str>,
}

fn unique<'facts, Item>(
    items: impl Iterator<Item = &'facts Item>,
    concept_of: impl Fn(&'facts Item) -> &'facts Concept,
) -> Vec<&'facts Item> {
    let mut seen = FxHashSet::default();
    items
        .filter(|&item| seen.insert(&*concept_of(item).key))
        .collect()
}

impl<'facts> Scan<'facts> {
    pub fn new(projects: impl Iterator<Item = &'facts OwnerScan>) -> Self {
        let projects: Vec<_> = projects.collect();
        let scans = || projects.iter().copied();
        let found = || scans().flat_map(|scan| &scan.concepts);
        let mut concepts = unique(found(), |concept| concept);
        concepts.sort_by_key(|concept| !concept.upstream);
        let packages: FxHashSet<&str> = scans()
            .flat_map(|scan| &scan.packages)
            .map(String::as_str)
            .collect();
        let mut owners = unique(scans().flat_map(|scan| &scan.owners), |owner| {
            &owner.concept
        });
        owners.retain(|Owner { concept, .. }| !is_published_copy(concept, &packages));
        Scan {
            concepts,
            owners,
            packages,
        }
    }

    pub fn findings(&self) -> Vec<Finding<'facts>> {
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
