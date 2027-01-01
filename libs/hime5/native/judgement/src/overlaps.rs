use hime5_facts::{
    ACROSS_PACKAGES, DISTINCT_MARKER, Fallback, OwnedValue, Owner, Place, ProjectFacts, Rule,
    SiteOutcome, Standing, Value, ValueSite, describe_concepts, describe_values, has_text,
    is_subset,
};
use rustc_hash::{FxHashMap, FxHashSet};

use super::finding::Finding;

const DERIVED_TAKES_NO_TAG: &str = " The derived set takes no @hime5 tag.";

#[derive(Debug, Default)]
pub struct Settled<'facts> {
    pub findings: Vec<Finding<'facts>>,
    pub unmatched: Vec<&'facts ValueSite>,
    pub copies: FxHashSet<&'facts Place>,
    pub excused: FxHashSet<&'facts Place>,
}

impl<'facts> Settled<'facts> {
    pub fn add_copy(&mut self, site: &'facts ValueSite, finding: Finding<'facts>) {
        let declaration = site.declared.as_ref().map(|declared| &declared.place);
        if site.standing == Standing::Distinct {
            self.excused.extend(declaration);
        } else {
            self.copies.extend(declaration);
            self.findings.push(finding);
        }
    }
}

struct Owners<'scan, 'facts> {
    all: &'scan [&'facts Owner],
    by_value: FxHashMap<Value<'facts>, Vec<usize>>,
}

impl<'scan, 'facts> Owners<'scan, 'facts> {
    fn new(all: &'scan [&'facts Owner]) -> Self {
        let mut by_value: FxHashMap<Value<'facts>, Vec<usize>> = FxHashMap::default();
        for (index, owner) in all.iter().enumerate() {
            for value in &owner.values {
                by_value.entry(value.borrowed()).or_default().push(index);
            }
        }
        Owners { all, by_value }
    }

    fn candidates(&self, outcome: &SiteOutcome) -> Vec<&'facts Owner> {
        let sharing = outcome
            .compared
            .iter()
            .filter_map(|value| self.by_value.get(&value.borrowed()));
        let mut indices: Vec<usize> = sharing.flatten().copied().collect();
        indices.sort_unstable();
        indices.dedup();
        indices
            .into_iter()
            .map(|index| self.all[index])
            .filter(|owner| may_own(&outcome.site, owner))
            .collect()
    }

    fn overlap(&self, outcome: &'facts SiteOutcome) -> Option<Finding<'facts>> {
        let SiteOutcome {
            site,
            compared: values,
            ..
        } = outcome;
        let (covering, others): (Vec<_>, Vec<_>) = self
            .candidates(outcome)
            .into_iter()
            .partition(|owner| is_subset(values, &owner.values));
        let covering = blocking(site, covering, |_| values);
        if !covering.is_empty() {
            let message = format!(
                "The values {} are owned by {}. {}{}",
                describe(values),
                describe_owners(&covering),
                advice_on(&covering),
                advice_on_tag(site)
            );
            return Some(Finding::new(&site.place, Rule::OwnerValueSet, message));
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
        Some(Finding::new(&site.place, Rule::OwnerExtension, message))
    }
}

fn advice_on(owners: &[&Owner]) -> String {
    if owners.iter().all(|owner| owner.concept.is_hidden) {
        return format!(
            "The package does not export them. Let the package export the owner and derive this set from it, or write {DISTINCT_MARKER} <reason> beside @hime5 when a change to the owner must not change this set."
        );
    }
    format!("Derive this set from the owner instead of restating it. {ACROSS_PACKAGES}")
}

const fn advice_on_tag(site: &ValueSite) -> &'static str {
    if site.concept.is_some() {
        DERIVED_TAKES_NO_TAG
    } else {
        ""
    }
}

fn may_own(site: &ValueSite, owner: &Owner) -> bool {
    let is_own_declaration = site.declared.as_ref().is_some_and(|declared| {
        declared.key == owner.concept.key || owner.derived_from.contains(&declared.key)
    });
    let is_named_apart = site
        .concept
        .as_ref()
        .is_some_and(|id| *id == owner.concept.id || owner.distinct_reason.is_some());
    !is_own_declaration && !is_named_apart
}

fn blocking<'facts>(
    site: &ValueSite,
    owners: impl IntoIterator<Item = &'facts Owner>,
    shared: impl Fn(&'facts Owner) -> &'facts [OwnedValue],
) -> Vec<&'facts Owner> {
    owners
        .into_iter()
        .filter(|owner| {
            has_text(shared(owner).iter().map(OwnedValue::borrowed))
                || site.concept.is_none() && owner.concept.place.file == site.place.file
        })
        .collect()
}

pub fn describe(values: &[OwnedValue]) -> String {
    describe_values(values.iter().map(OwnedValue::borrowed))
}

fn describe_owners(owners: &[&Owner]) -> String {
    describe_concepts(owners.iter().map(|owner| &owner.concept))
}

pub fn settle<'facts>(owners: &[&'facts Owner], facts: &'facts [ProjectFacts]) -> Settled<'facts> {
    let owners = Owners::new(owners);
    let mut settled = Settled::default();
    for outcome in facts.iter().flat_map(|project| &project.sites) {
        let site = &outcome.site;
        if let Some(finding) = owners.overlap(outcome) {
            settled.add_copy(site, finding);
            continue;
        }
        match &outcome.fallback {
            Fallback::Nothing => {}
            Fallback::Problem(problem) => settled.add_copy(site, problem.into()),
            Fallback::Unmatched => settled.unmatched.push(site),
        }
    }
    settled
}
