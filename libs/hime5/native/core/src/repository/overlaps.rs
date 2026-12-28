use rustc_hash::FxHashMap;

use super::finding::Finding;
use crate::facts::{Comparison, Owner, ProjectFacts, SitePlace, Unowned};
use crate::lookup::ACROSS_PACKAGES;
use crate::value::{OwnedValue, Value, describe_values, has_text, is_subset};

#[derive(Debug, Default)]
pub struct Settled<'facts> {
    pub findings: Vec<Finding<'facts>>,
    pub unowned: Vec<&'facts Unowned>,
}

struct Owners<'scan, 'facts> {
    all: &'scan [&'facts Owner],
    by_value: FxHashMap<Value<'facts>, Vec<usize>>,
    empty: Vec<usize>,
}

impl<'scan, 'facts> Owners<'scan, 'facts> {
    fn new(all: &'scan [&'facts Owner]) -> Self {
        let mut by_value: FxHashMap<Value<'facts>, Vec<usize>> = FxHashMap::default();
        let mut empty = Vec::new();
        for (index, owner) in all.iter().enumerate() {
            if owner.values.is_empty() {
                empty.push(index);
            }
            for value in &owner.values {
                by_value.entry(value.borrowed()).or_default().push(index);
            }
        }
        Owners {
            all,
            by_value,
            empty,
        }
    }

    fn candidates(&self, comparison: &Comparison) -> Vec<&'facts Owner> {
        let sharing = comparison
            .values
            .iter()
            .filter_map(|value| self.by_value.get(&value.borrowed()));
        let mut indices: Vec<usize> = sharing.chain([&self.empty]).flatten().copied().collect();
        indices.sort_unstable();
        indices.dedup();
        indices
            .into_iter()
            .map(|index| self.all[index])
            .filter(|owner| may_own(comparison, owner))
            .collect()
    }

    fn overlap(&self, comparison: &'facts Comparison) -> Option<Finding<'facts>> {
        let Comparison { site, values, .. } = comparison;
        let (covering, others): (Vec<_>, Vec<_>) = self
            .candidates(comparison)
            .into_iter()
            .partition(|owner| is_subset(values, &owner.values));
        let covering = blocking(site, covering, |_| values);
        if !covering.is_empty() {
            let message = format!(
                "The values {} are owned by {}. Derive this set from the owner instead of restating it. {ACROSS_PACKAGES}",
                describe(values),
                describe_owners(&covering)
            );
            return Some(Finding::new(place_of(site), "owner-value-set", message));
        }
        let extended = others
            .into_iter()
            .filter(|owner| is_subset(&owner.values, values));
        let extended = blocking(site, extended, |owner| &owner.values);
        if extended.is_empty() {
            return None;
        }
        let is_added =
            |value: &&OwnedValue| !extended.iter().any(|owner| owner.values.contains(value));
        let added = values.iter().filter(is_added).map(OwnedValue::borrowed);
        let message = format!(
            "This set adds {} to {}. Derive from the owner or extend the owner instead of restating its values. {ACROSS_PACKAGES}",
            describe_values(added),
            describe_owners(&extended)
        );
        Some(Finding::new(place_of(site), "owner-extension", message))
    }
}

fn place_of(site: &SitePlace) -> (&str, usize, usize) {
    (&site.file, site.line, site.column)
}

fn may_own(Comparison { site, excluded, .. }: &Comparison, owner: &Owner) -> bool {
    let is_own_declaration = site
        .declaration
        .as_ref()
        .is_some_and(|key| *key == owner.concept.key || owner.derived_from.contains(key));
    let is_named_apart = site
        .concept
        .as_ref()
        .is_some_and(|id| *id == owner.concept.id || owner.distinct_reason.is_some());
    !is_own_declaration && !is_named_apart && !excluded.contains(&owner.concept.key)
}

fn blocking<'facts>(
    site: &SitePlace,
    owners: impl IntoIterator<Item = &'facts Owner>,
    shared: impl Fn(&'facts Owner) -> &'facts [OwnedValue],
) -> Vec<&'facts Owner> {
    owners
        .into_iter()
        .filter(|owner| {
            has_text(shared(owner).iter().map(OwnedValue::borrowed))
                || site.concept.is_none() && owner.concept.file == site.file
        })
        .collect()
}

pub fn describe(values: &[OwnedValue]) -> String {
    describe_values(values.iter().map(OwnedValue::borrowed))
}

fn describe_owners(owners: &[&Owner]) -> String {
    let described = owners.iter().map(|Owner { concept, .. }| {
        format!("{} ({}) at {}", concept.id, concept.name, concept.place())
    });
    described.collect::<Vec<_>>().join(", ")
}

pub fn settle<'facts>(owners: &[&'facts Owner], facts: &'facts [ProjectFacts]) -> Settled<'facts> {
    let owners = Owners::new(owners);
    let mut settled = Settled::default();
    for outcome in facts.iter().flat_map(|project| &project.sites) {
        let overlap = outcome
            .comparison
            .as_ref()
            .and_then(|comparison| owners.overlap(comparison));
        if let Some(finding) = overlap {
            settled.findings.push(finding);
        } else {
            settled
                .findings
                .extend(outcome.fallback.problems.iter().map(Finding::from));
            settled.unowned.extend(&outcome.fallback.unowned);
        }
    }
    settled
}
