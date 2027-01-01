use hime5_facts::{
    ACROSS_PACKAGES, DISTINCT_MARKER, Place, ProjectFacts, Rule, TextConstant, Value,
    describe_values,
};
use rustc_hash::{FxHashMap, FxHashSet};

use super::finding::Finding;
use super::scan::needless_distinct;

#[derive(Debug, Default)]
pub struct RepeatedTexts<'facts> {
    pub findings: Vec<Finding<'facts>>,
    pub copies: FxHashSet<&'facts Place>,
}

fn constants_by_text(facts: &[ProjectFacts]) -> FxHashMap<&str, Vec<&TextConstant>> {
    let mut seen = FxHashSet::default();
    let mut constants: Vec<&TextConstant> = facts
        .iter()
        .flat_map(|project| &project.texts)
        .filter(|constant| seen.insert(&constant.place))
        .collect();
    constants.sort_by_key(|constant| &constant.place);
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
        "{} is already the value of {}. Import that constant instead of declaring the text again, or write {DISTINCT_MARKER} <reason> beside @hime5 when a change to one must not change the other. {ACROSS_PACKAGES}",
        describe_values([Value::Text(&copy.text)]),
        described(first)
    );
    Finding::new(&copy.place, Rule::DuplicateText, message)
}

pub fn repeated_texts(facts: &[ProjectFacts]) -> RepeatedTexts<'_> {
    let mut found = RepeatedTexts::default();
    for group in constants_by_text(facts).into_values() {
        if let [constant] = group[..] {
            if constant.is_distinct {
                let needless = needless_distinct(&constant.place, &constant.name);
                found.findings.push(needless);
            }
            continue;
        }
        let mut shared = group.into_iter().filter(|constant| !constant.is_distinct);
        let Some(first) = shared.next() else {
            continue;
        };
        for copy in shared {
            found.copies.insert(&copy.place);
            found.findings.push(finding(copy, first));
        }
    }
    found
}
