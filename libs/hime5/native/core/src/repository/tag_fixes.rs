use rustc_hash::{FxHashMap, FxHashSet};

use super::finding::{Finding, Place, compare_places};
use crate::facts::{Fix, Known, MissingTag, ProjectFacts};

const RULE: Known = "concept-tag";
const ALREADY_DEFINED: Known = "the concept id is already defined";

#[derive(Debug, Default)]
pub struct Assignment<'facts> {
    pub tagged: Vec<&'facts MissingTag>,
    pub skipped: Vec<(&'facts MissingTag, Known)>,
}

pub fn place_of(tag: &MissingTag) -> Place<'_> {
    (&tag.file, tag.line, tag.column)
}

fn missing_tags(facts: &[ProjectFacts]) -> Vec<&MissingTag> {
    let missing = facts
        .iter()
        .flat_map(|project| &project.tag_changes.missing);
    let placed: FxHashMap<Place<'_>, &MissingTag> =
        missing.map(|tag| (place_of(tag), tag)).collect();
    let mut tags: Vec<&MissingTag> = placed.into_values().collect();
    tags.sort_unstable_by(|left, right| compare_places(place_of(left), place_of(right)));
    tags
}

pub fn assigned(facts: &[ProjectFacts]) -> Assignment<'_> {
    let mut assignment = Assignment::default();
    let missing = missing_tags(facts);
    if missing.is_empty() {
        return assignment;
    }
    let concepts = facts
        .iter()
        .flat_map(|project| &project.owner_scan.concepts);
    let mut taken: FxHashSet<&str> = concepts.map(|concept| &*concept.id).collect();
    for tag in missing {
        let already_defined = || taken.contains(&*tag.concept).then_some(ALREADY_DEFINED);
        if let Some(reason) = tag.blocker.or_else(already_defined) {
            assignment.skipped.push((tag, reason));
        } else {
            taken.insert(&tag.concept);
            assignment.tagged.push(tag);
        }
    }
    assignment
}

fn fixes(facts: &[ProjectFacts]) -> FxHashMap<Place<'_>, &Fix> {
    let tagged = assigned(facts)
        .tagged
        .into_iter()
        .map(|tag| (place_of(tag), &tag.fix));
    let derived = facts
        .iter()
        .flat_map(|project| &project.tag_changes.derived)
        .map(|tag| ((&*tag.file, tag.line, tag.column), &tag.fix));
    tagged
        .chain(derived)
        .filter_map(|(place, fix)| Some((place, fix.as_ref()?)))
        .collect()
}

pub fn attach<'facts>(facts: &'facts [ProjectFacts], findings: &mut [Finding<'facts>]) {
    let fixes = fixes(facts);
    for finding in findings.iter_mut().filter(|finding| finding.rule == RULE) {
        if let Some(fix) = fixes.get(&finding.place()) {
            finding.fix = Some(fix);
        }
    }
}
