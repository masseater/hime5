use hime5_facts::{
    ACROSS_PACKAGES, Place, ProjectFacts, Rule, TextConstant, Value, describe_values,
};
use rustc_hash::{FxHashMap, FxHashSet};

use super::finding::{Finding, Restated};

#[derive(Debug, Default)]
pub struct RepeatedTexts<'facts> {
    pub findings: Vec<Finding<'facts>>,
    pub restated: Vec<Restated<'facts>>,
    pub copies: FxHashSet<&'facts Place>,
}

fn constants_by_text(facts: &[ProjectFacts]) -> FxHashMap<&str, Vec<&TextConstant>> {
    let mut seen = FxHashSet::default();
    let mut constants: Vec<&TextConstant> = facts
        .iter()
        .flat_map(|project| &project.texts)
        .filter(|constant| seen.insert(&constant.place))
        .collect();
    constants.sort_by_key(|constant| (constant.concept.is_none(), &constant.place));
    let mut by_text: FxHashMap<&str, Vec<&TextConstant>> = FxHashMap::default();
    for constant in constants {
        by_text.entry(&constant.text).or_default().push(constant);
    }
    by_text
}

fn described(
    TextConstant {
        place,
        name,
        concept,
        ..
    }: &TextConstant,
) -> String {
    let place = place.line_text();
    concept.as_ref().map_or_else(
        || format!("{name} at {place}"),
        |concept| format!("{concept} ({name}) at {place}"),
    )
}

fn finding<'facts>(copy: &'facts TextConstant, first: &TextConstant) -> Finding<'facts> {
    let message = format!(
        "{} is already the value of {}. Import that constant instead of declaring the text again. {ACROSS_PACKAGES}",
        describe_values([Value::Text(&copy.text)]),
        described(first)
    );
    Finding::new(&copy.place, Rule::DuplicateText, message)
}

pub fn repeated_texts(facts: &[ProjectFacts]) -> RepeatedTexts<'_> {
    let mut found = RepeatedTexts::default();
    for group in constants_by_text(facts).into_values() {
        let Some((first, copies)) = group.split_first() else {
            continue;
        };
        for &copy in copies {
            let finding = finding(copy, first);
            if let Some(concept) = &copy.concept {
                found.restated.push(Restated::new(concept, finding));
            } else {
                found.copies.insert(&copy.place);
                found.findings.push(finding.or_another_concept());
            }
        }
    }
    found
}
