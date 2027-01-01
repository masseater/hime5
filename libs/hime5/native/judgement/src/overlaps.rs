use hime5_facts::{
    ACROSS_PACKAGES, Fallback, OwnedValue, Owner, Place, ProjectFacts, Rule, SiteOutcome, Value,
    ValueSite, WIDER_SET, describe_concepts, describe_values, has_text, is_subset, same_values,
};
use rustc_hash::{FxHashMap, FxHashSet};

use super::finding::{Finding, Restated};

#[derive(Debug, Default)]
pub struct Settled<'facts> {
    pub findings: Vec<Finding<'facts>>,
    pub restated: Vec<Restated<'facts>>,
    pub unmatched: Vec<&'facts ValueSite>,
    pub copies: FxHashSet<&'facts Place>,
}

impl<'facts> Settled<'facts> {
    pub fn add(&mut self, site: &'facts ValueSite, finding: Finding<'facts>) {
        match &site.concept {
            Some(concept) if site.is_concept => self.restated.push(Restated::new(concept, finding)),
            _ => self.add_copy(site, finding.or_another_concept()),
        }
    }

    pub fn add_copy(&mut self, site: &'facts ValueSite, finding: Finding<'facts>) {
        self.copies
            .extend(site.declared.as_ref().map(|declared| &declared.place));
        self.findings.push(finding);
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
        let covering = covering
            .into_iter()
            .filter(|owner| !(site.is_concept && same_values(values, &owner.values)));
        let covering = blocking(site, covering, |_| values);
        if !covering.is_empty() {
            let message = format!(
                "The values {} are owned by {}. {}",
                describe(values),
                describe_owners(&covering),
                advice_on(&covering)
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
            "This set adds {} to {}. {}",
            describe_values(added),
            describe_owners(&extended),
            extension_advice_on(&extended)
        );
        Some(Finding::new(&site.place, Rule::OwnerExtension, message))
    }
}

fn are_hidden(owners: &[&Owner]) -> bool {
    owners.iter().all(|owner| owner.is_hidden)
}

fn advice_on(owners: &[&Owner]) -> String {
    if are_hidden(owners) {
        return "The package does not export them. Let the package export the owner and derive this set from it.".to_owned();
    }
    let widened = if owners.iter().all(|owner| owner.is_widened) {
        " The type of the owner does not hold its values, so write the owner `as const` without a wider annotation when a type needs them."
    } else {
        ""
    };
    format!("Derive this set from the owner instead of restating it.{widened} {ACROSS_PACKAGES}")
}

fn extension_advice_on(owners: &[&Owner]) -> String {
    if are_hidden(owners) {
        return "The package does not export them. Let the package export the owner and build this set from it.".to_owned();
    }
    format!("{WIDER_SET} {ACROSS_PACKAGES}")
}

fn may_own(site: &ValueSite, owner: &Owner) -> bool {
    !site.declared.as_ref().is_some_and(|declared| {
        declared.key == owner.concept.key || owner.derived_from.contains(&declared.key)
    })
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
            settled.add(site, finding);
            continue;
        }
        match &outcome.fallback {
            Fallback::Nothing => {}
            Fallback::Problem(problem) if problem.rule == Rule::LibraryValueSet => {
                settled.add(site, problem.into());
            }
            Fallback::Problem(problem) => settled.add_copy(site, problem.into()),
            Fallback::Unmatched => settled.unmatched.push(site),
        }
    }
    settled
}
