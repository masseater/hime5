use hime5_facts::{ACROSS_PACKAGES, ProjectFacts, Rule, TextConstant, Value, describe_values};
use rustc_hash::{FxHashMap, FxHashSet};

use super::finding::Finding;
use super::settled::Settled;

fn constants_by_text<'facts>(
    facts: &'facts [ProjectFacts],
    settled: &Settled<'facts>,
) -> FxHashMap<&'facts str, Vec<&'facts TextConstant>> {
    let mut seen = FxHashSet::default();
    let mut constants: Vec<&'facts TextConstant> = facts
        .iter()
        .flat_map(|project| &project.texts)
        .filter(|constant| !settled.is_copy(&constant.place) && seen.insert(&constant.place))
        .collect();
    constants.sort_by_key(|constant| (constant.concept.is_none(), &constant.place));
    let mut by_text: FxHashMap<&str, Vec<&'facts TextConstant>> = FxHashMap::default();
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

pub fn settle_texts<'facts>(facts: &'facts [ProjectFacts], settled: &mut Settled<'facts>) {
    for group in constants_by_text(facts, settled).into_values() {
        let Some((first, copies)) = group.split_first() else {
            continue;
        };
        for &copy in copies {
            settled.add(
                copy.concept.as_deref(),
                Some(&copy.place),
                finding(copy, first),
            );
        }
    }
}
