use std::borrow::Cow;
use std::cmp::Ordering;

use hime5_facts::{CONCEPT_MARKER, Fix, Place, Problem, Rule, TagFix, TagProblem};
use serde::Serialize;

use super::member::as_text;

#[derive(Clone, Debug, Serialize)]
pub struct Finding<'facts> {
    #[serde(flatten)]
    pub place: &'facts Place,
    pub rule: Rule,
    pub message: Cow<'facts, str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<&'facts Fix>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Restated<'facts> {
    #[serde(rename = "conceptId")]
    pub concept: &'facts str,
    #[serde(serialize_with = "as_text")]
    pub location: &'facts Place,
    #[serde(flatten)]
    pub finding: Finding<'facts>,
}

impl<'facts> Restated<'facts> {
    pub const fn new(concept: &'facts str, finding: Finding<'facts>) -> Self {
        Restated {
            concept,
            location: finding.place,
            finding,
        }
    }
}

impl<'facts> Finding<'facts> {
    pub fn new(place: &'facts Place, rule: Rule, message: String) -> Self {
        Finding {
            place,
            rule,
            message: message.into(),
            fix: None,
        }
    }

    pub fn or_another_concept(mut self) -> Self {
        let message = self.message.to_mut();
        message.push_str(
            " When it is another concept that holds the same values by chance, declare it as a constant or a type with an ",
        );
        message.push_str(CONCEPT_MARKER);
        message.push_str(" id of its own.");
        self
    }
}

impl<'facts> From<&'facts Problem> for Finding<'facts> {
    fn from(problem: &'facts Problem) -> Self {
        Finding {
            place: &problem.place,
            rule: problem.rule,
            message: Cow::Borrowed(&problem.message),
            fix: None,
        }
    }
}

impl<'facts> From<&'facts TagProblem> for Finding<'facts> {
    fn from(problem: &'facts TagProblem) -> Self {
        Finding {
            place: &problem.place,
            rule: Rule::ConceptTag,
            message: Cow::Borrowed(&problem.message),
            fix: match &problem.fix {
                TagFix::Written(fix) => fix.as_ref(),
                TagFix::Missing(_) => None,
            },
        }
    }
}

pub fn compare(left: &Finding<'_>, right: &Finding<'_>) -> Ordering {
    left.place
        .cmp(right.place)
        .then_with(|| left.rule.cmp(&right.rule))
        .then_with(|| left.message.cmp(&right.message))
}

pub fn are_same(left: &Finding<'_>, right: &Finding<'_>) -> bool {
    compare(left, right).is_eq()
}

pub fn sort(findings: &mut Vec<Finding<'_>>) {
    findings.sort_by(compare);
    findings.dedup_by(|next, kept| are_same(next, kept));
}
