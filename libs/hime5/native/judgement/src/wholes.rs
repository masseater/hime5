use hime5_facts::paths::is_test_path;
use hime5_facts::{
    ACROSS_PACKAGES, Declared, Naming, Owner, Place, ProjectFacts, Rule, Text, ValueSite,
    describe_values, is_subset,
};
use rustc_hash::FxHashSet;

use super::finding::{Finding, Restated};

pub struct Wholes<'facts>(Vec<&'facts ValueSite>);

fn is_original(whole: &ValueSite, part: &ValueSite) -> bool {
    let rank = |site: &ValueSite| {
        (
            matches!(site.naming, Naming::Untagged),
            site.built_from.is_empty(),
            site.place.clone(),
        )
    };
    rank(whole) < rank(part)
}

fn holds(whole: &ValueSite, part: &ValueSite) -> bool {
    !is_test_path(&whole.place.file)
        && is_subset(&part.values, &whole.values)
        && part.may_restate(&part.values, &whole.place.file)
        && (whole.values.len() > part.values.len() || is_original(whole, part))
}

fn concept_of(site: &ValueSite) -> Option<(&str, &Declared)> {
    match (&site.naming, &site.declared) {
        (Naming::Concept(id), Some(declared)) => Some((id, declared)),
        _ => None,
    }
}

impl<'facts> Wholes<'facts> {
    pub fn new(facts: &'facts [ProjectFacts]) -> Self {
        let outcomes = facts.iter().flat_map(|project| &project.sites);
        Self(outcomes.map(|outcome| &outcome.site).collect())
    }

    fn is_within_a_set_built_from(&self, part: &ValueSite, whole: &ValueSite) -> bool {
        self.0
            .iter()
            .any(|site| site.is_built_from(part) && is_subset(&whole.values, &site.values))
    }

    fn part_in(
        &self,
        part: &'facts ValueSite,
        owners: &FxHashSet<&'facts Text>,
    ) -> Option<Restated<'facts>> {
        let (id, declared) = concept_of(part)?;
        if owners.contains(&declared.key) {
            return None;
        }
        let (whole, wider) = self.0.iter().find_map(|&whole| {
            let found = concept_of(whole)?;
            let is_type = !owners.contains(&found.1.key);
            (is_type
                && whole.values.len() > part.values.len()
                && holds(whole, part)
                && !self.is_within_a_set_built_from(part, whole))
            .then_some(found)
        })?;
        let message = format!(
            "The values {} are a part of {whole} at {}. Derive this set from it instead of writing the values again. {ACROSS_PACKAGES}",
            describe_values(&part.values),
            wider.place.line_text()
        );
        let finding = Finding::new(&part.place, Rule::DuplicateValueSet, message);
        Some(Restated::new(id, finding))
    }

    pub fn parts(&self, owners: &[&'facts Owner]) -> Vec<Restated<'facts>> {
        let owners = owners.iter().map(|owner| &owner.concept.key).collect();
        self.0
            .iter()
            .filter_map(|part| self.part_in(part, &owners))
            .collect()
    }

    pub fn of(&self, declaration: &Place) -> Option<&'facts Place> {
        self.0.iter().find_map(|part| {
            let declared = part.declared.as_ref()?;
            if declared.place != *declaration {
                return None;
            }
            self.0
                .iter()
                .find(|whole| holds(whole, part) && !self.is_within_a_set_built_from(part, whole))
                .map(|whole| &whole.place)
        })
    }
}
