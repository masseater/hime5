use std::borrow::Cow;

use hime5_facts::{Fix, Place, Problem, Rule, TagChange, TagProblem, compare};
use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
pub struct Finding<'facts> {
    #[serde(flatten)]
    pub place: &'facts Place,
    pub rule: Rule,
    pub message: Cow<'facts, str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<&'facts Fix>,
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
            fix: match &problem.change {
                Some(TagChange::Remove(fix)) => Some(fix),
                _ => None,
            },
        }
    }
}

pub fn sort(findings: &mut Vec<Finding<'_>>) {
    findings.sort_by(|left, right| {
        left.place
            .cmp(right.place)
            .then_with(|| left.rule.cmp(&right.rule))
            .then_with(|| compare(&left.message, &right.message))
    });
    findings.dedup_by(|next, kept| {
        next.place == kept.place && next.rule == kept.rule && next.message == kept.message
    });
}
