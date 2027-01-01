use hime5_facts::{Fix, Place, ProjectFacts, Rule, TagChange};
use rustc_hash::{FxHashMap, FxHashSet};

use super::finding::Finding;

struct NewTag<'facts> {
    concept: &'facts str,
    fix: &'facts Fix,
}

fn new_tags(facts: &[ProjectFacts]) -> FxHashMap<&Place, NewTag<'_>> {
    facts
        .iter()
        .flat_map(|project| &project.tags)
        .filter_map(|problem| match &problem.change {
            Some(TagChange::Add { concept, fix }) => {
                Some((&problem.place, NewTag { concept, fix }))
            }
            _ => None,
        })
        .collect()
}

pub fn attach<'facts>(facts: &'facts [ProjectFacts], findings: &mut [Finding<'facts>]) {
    let tags = new_tags(facts);
    if tags.is_empty() {
        return;
    }
    let concepts = facts
        .iter()
        .flat_map(|project| &project.owner_scan.concepts);
    let mut taken: FxHashSet<&str> = concepts.map(|concept| &*concept.id).collect();
    for finding in findings {
        if finding.rule != Rule::ConceptTag {
            continue;
        }
        if let Some(NewTag { concept, fix }) = tags.get(finding.place) {
            if taken.insert(concept) {
                finding.fix = Some(fix);
            } else {
                let message = finding.message.to_mut();
                message.push_str(" The id ");
                message.push_str(concept);
                message.push_str(" is already defined, so choose another.");
            }
        }
    }
}
