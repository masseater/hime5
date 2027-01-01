use hime5_facts::{
    ACROSS_PACKAGES, Fallback, Naming, OwnedValue, Owner, ProjectFacts, Rule, SiteOutcome, Value,
    ValueSite, WIDER_SET, describe_concepts, describe_values, has_text, is_subset, same_values,
};
use rustc_hash::FxHashMap;

use super::finding::Finding;
use super::settled::Settled;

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

    fn overlaps(&self, outcome: &'facts SiteOutcome) -> Vec<Finding<'facts>> {
        let SiteOutcome { site, compared, .. } = outcome;
        let (covering, others): (Vec<_>, Vec<_>) = self
            .candidates(outcome)
            .into_iter()
            .partition(|owner| is_subset(compared, &owner.values));
        let covered = covered_by(site, compared, covering);
        let extends = if covered.is_none() || site.naming.is_concept() {
            extension_of(site, compared, others)
        } else {
            None
        };
        covered.into_iter().chain(extends).collect()
    }
}

fn covered_by<'facts>(
    site: &'facts ValueSite,
    values: &'facts [OwnedValue],
    covering: Vec<&'facts Owner>,
) -> Option<Finding<'facts>> {
    let covering = covering.into_iter().filter(|owner| {
        !site.naming.is_concept() || owner.concept.upstream || !same_values(values, &owner.values)
    });
    let covering = blocking(site, covering, |_| values);
    if covering.is_empty() {
        return None;
    }
    let message = format!(
        "The values {} are owned by {}. {}",
        describe_values(values),
        describe_owners(&covering),
        advice_on(&covering)
    );
    Some(Finding::new(&site.place, Rule::OwnerValueSet, message))
}

fn extension_of<'facts>(
    site: &'facts ValueSite,
    values: &'facts [OwnedValue],
    others: Vec<&'facts Owner>,
) -> Option<Finding<'facts>> {
    let extended = others
        .into_iter()
        .filter(|owner| is_subset(&owner.values, values));
    let extended = blocking(site, extended, |owner| &owner.values);
    if extended.is_empty() {
        return None;
    }
    let is_added = |value: &&OwnedValue| !extended.iter().any(|owner| owner.values.contains(value));
    let added: Vec<&OwnedValue> = values.iter().filter(is_added).collect();
    let owned_by = describe_owners(&extended);
    let message = if added.is_empty() {
        format!(
            "This set holds the values of {owned_by} together. {}",
            union_advice_on(&extended)
        )
    } else {
        format!(
            "This set adds {} to {owned_by}. {}",
            describe_values(added),
            extension_advice_on(&extended)
        )
    };
    Some(Finding::new(&site.place, Rule::OwnerExtension, message))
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

fn union_advice_on(owners: &[&Owner]) -> String {
    if are_hidden(owners) {
        return "The package does not export them. Let the package export the owners and build this set from them.".to_owned();
    }
    format!("Build this set from those owners instead of restating it. {ACROSS_PACKAGES}")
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
            has_text(shared(owner))
                || matches!(site.naming, Naming::Untagged)
                    && owner.concept.place.file == site.place.file
        })
        .collect()
}

fn describe_owners(owners: &[&Owner]) -> String {
    describe_concepts(owners.iter().map(|owner| &owner.concept))
}

pub fn settle<'facts>(
    owners: &[&'facts Owner],
    facts: &'facts [ProjectFacts],
    settled: &mut Settled<'facts>,
) -> Vec<&'facts ValueSite> {
    let owners = Owners::new(owners);
    let mut compared = Vec::new();
    for outcome in facts.iter().flat_map(|project| &project.sites) {
        let site = &outcome.site;
        let overlaps = owners.overlaps(outcome);
        let is_settled = !overlaps.is_empty() && !site.naming.is_concept();
        for finding in overlaps {
            settled.add_site(site, finding);
        }
        if is_settled {
            continue;
        }
        match &outcome.fallback {
            Fallback::Nothing => {}
            Fallback::Dependency(problem) => {
                settled.add_site(site, problem.into());
                if site.naming.is_concept() {
                    compared.push(site);
                }
            }
            Fallback::Source(problem) => settled.add_site_copy(site, problem.into()),
            Fallback::Unmatched => compared.push(site),
        }
    }
    compared
}
