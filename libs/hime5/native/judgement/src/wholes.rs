use hime5_facts::paths::is_test_path;
use hime5_facts::{Declared, Naming, Place, ProjectFacts, ValueSite, has_text, is_subset};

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
        && (whole.values.len() > part.values.len() || is_original(whole, part))
}

impl<'facts> Wholes<'facts> {
    pub fn new(facts: &'facts [ProjectFacts]) -> Self {
        let outcomes = facts.iter().flat_map(|project| &project.sites);
        Self(outcomes.map(|outcome| &outcome.site).collect())
    }

    fn is_within_a_set_built_from(&self, part: &Declared, whole: &ValueSite) -> bool {
        self.0.iter().any(|site| {
            site.built_from.contains(&part.key) && is_subset(&whole.values, &site.values)
        })
    }

    pub fn of(&self, declaration: &Place) -> Option<&'facts Place> {
        self.0.iter().find_map(|part| {
            let declared = part.declared.as_ref()?;
            if declared.place != *declaration || !has_text(&part.values) {
                return None;
            }
            self.0
                .iter()
                .find(|whole| {
                    holds(whole, part) && !self.is_within_a_set_built_from(declared, whole)
                })
                .map(|whole| &whole.place)
        })
    }
}
