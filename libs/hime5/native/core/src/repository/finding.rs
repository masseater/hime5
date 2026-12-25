use std::borrow::Cow;
use std::cmp::Ordering;

use serde::Serialize;

use crate::facts::{Fix, Known, Problem};
use crate::strings;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Finding<'facts> {
    pub file: &'facts str,
    pub line: usize,
    pub column: usize,
    pub rule: Known,
    pub message: Cow<'facts, str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<&'facts Fix>,
}

pub type Place<'facts> = (&'facts str, usize, usize);

impl<'facts> Finding<'facts> {
    #[must_use]
    pub fn new((file, line, column): Place<'facts>, rule: Known, message: String) -> Self {
        Finding {
            file,
            line,
            column,
            rule,
            message: message.into(),
            fix: None,
        }
    }

    #[must_use]
    pub const fn place(&self) -> Place<'facts> {
        (self.file, self.line, self.column)
    }
}

impl<'facts> From<&'facts Problem> for Finding<'facts> {
    fn from(problem: &'facts Problem) -> Self {
        Finding {
            file: &problem.file,
            line: problem.line,
            column: problem.column,
            rule: problem.rule,
            message: Cow::Borrowed(&problem.message),
            fix: problem.fix.as_ref(),
        }
    }
}

pub fn compare_places(left: Place<'_>, right: Place<'_>) -> Ordering {
    strings::compare(left.0, right.0).then((left.1, left.2).cmp(&(right.1, right.2)))
}

pub fn sort(findings: &mut Vec<Finding<'_>>) {
    findings.sort_by(|left, right| {
        compare_places(left.place(), right.place())
            .then_with(|| left.rule.cmp(right.rule))
            .then_with(|| strings::compare(&left.message, &right.message))
    });
    findings.dedup_by(|next, kept| {
        next.place() == kept.place() && next.rule == kept.rule && next.message == kept.message
    });
}
