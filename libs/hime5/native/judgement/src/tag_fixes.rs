use hime5_facts::{NewTag, Place, ProjectFacts, Rule, TagFix};
use rustc_hash::{FxHashMap, FxHashSet};

use super::finding::Finding;
use super::wholes::Wholes;

fn new_tags(facts: &[ProjectFacts]) -> FxHashMap<&Place, &NewTag> {
    facts
        .iter()
        .flat_map(|project| &project.tags)
        .filter_map(|problem| match &problem.fix {
            TagFix::Missing(tag) => Some((&problem.place, tag.as_ref()?)),
            TagFix::Written(_) => None,
        })
        .collect()
}

pub fn attach<'facts>(
    facts: &'facts [ProjectFacts],
    wholes: &Wholes<'facts>,
    findings: &mut [Finding<'facts>],
) {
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
            if let Some(whole) = wholes.of(finding.place) {
                let message = finding.message.to_mut();
                message.push_str(" The set at ");
                message.push_str(&whole.line_text());
                message.push_str(" holds its values, so derive it from that set, or choose the id by hand when it is another concept.");
            } else if taken.insert(concept) {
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
