use std::fmt;

use hime5_facts::{Blocker, Fix, MissingTag, NewTag, Place, ProjectFacts, Rule, TagChange};
use rustc_hash::{FxHashMap, FxHashSet};

use super::finding::Finding;

#[derive(Clone, Copy, Debug)]
pub enum Skip<'facts> {
    Blocked(&'facts Blocker),
    AlreadyDefined,
    ChangedOnDisk,
}

impl fmt::Display for Skip<'_> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Blocked(blocker) => blocker.fmt(formatter),
            Self::AlreadyDefined => formatter.write_str("the concept id is already defined"),
            Self::ChangedOnDisk => formatter.write_str(
                "the file on disk is no longer the text that was read, so run the command again",
            ),
        }
    }
}

#[derive(Debug, Default)]
pub struct Assignment<'facts> {
    pub tagged: Vec<(&'facts MissingTag, &'facts NewTag)>,
    pub skipped: Vec<(&'facts MissingTag, Skip<'facts>)>,
}

fn missing_tags(facts: &[ProjectFacts]) -> Vec<&MissingTag> {
    let placed: FxHashMap<&Place, &MissingTag> = facts
        .iter()
        .flat_map(|project| &project.tags)
        .filter_map(|problem| match &problem.change {
            Some(TagChange::Add(tag)) => Some((&tag.place, tag)),
            _ => None,
        })
        .collect();
    let mut tags: Vec<&MissingTag> = placed.into_values().collect();
    tags.sort_unstable_by_key(|tag| &tag.place);
    tags
}

#[must_use]
pub fn assign_tags(facts: &[ProjectFacts]) -> Assignment<'_> {
    let mut assignment = Assignment::default();
    let missing = missing_tags(facts);
    if missing.is_empty() {
        return assignment;
    }
    let concepts = facts
        .iter()
        .flat_map(|project| &project.owner_scan.concepts);
    let mut taken: FxHashSet<&str> = concepts.map(|concept| &*concept.id).collect();
    for missing in missing {
        match &missing.tag {
            Err(blocker) => assignment.skipped.push((missing, Skip::Blocked(blocker))),
            Ok(tag) if taken.insert(&tag.concept) => assignment.tagged.push((missing, tag)),
            Ok(_) => assignment.skipped.push((missing, Skip::AlreadyDefined)),
        }
    }
    assignment
}

pub fn attach<'facts>(facts: &'facts [ProjectFacts], findings: &mut [Finding<'facts>]) {
    let fixes: FxHashMap<&Place, &Fix> = assign_tags(facts)
        .tagged
        .into_iter()
        .map(|(missing, tag)| (&missing.place, &tag.fix))
        .collect();
    for finding in findings {
        if finding.rule == Rule::ConceptTag
            && let Some(fix) = fixes.get(finding.place)
        {
            finding.fix = Some(fix);
        }
    }
}
