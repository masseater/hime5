use std::sync::Arc;

use serde::Serialize;

use crate::value::OwnedValue;

pub type Text = Arc<str>;
pub type Known = &'static str;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Fix {
    pub start: u32,
    pub end: u32,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Problem {
    pub file: Text,
    pub line: usize,
    pub column: usize,
    pub rule: Known,
    pub message: String,
    pub fix: Option<Fix>,
}

#[derive(Clone, Debug)]
pub struct Concept {
    pub key: Text,
    pub id: Text,
    pub name: Text,
    pub file: Text,
    pub line: usize,
    pub column: usize,
    pub package: Option<Text>,
    pub upstream: bool,
}

impl Concept {
    pub fn place(&self) -> String {
        format!("{}:{}", self.file, self.line)
    }
}

#[derive(Clone, Debug)]
pub struct Owner {
    pub concept: Concept,
    pub values: Vec<OwnedValue>,
    pub distinct_reason: Option<String>,
    pub derived_from: Vec<Text>,
}

#[derive(Clone, Debug)]
pub struct Holder {
    pub concept: Concept,
    pub values: Vec<OwnedValue>,
}

#[derive(Clone, Debug)]
pub struct Candidate {
    pub concept: Concept,
    pub values: Vec<OwnedValue>,
    pub kind: Known,
    pub reason: String,
}

#[derive(Clone, Debug, Default)]
pub struct OwnerScan {
    pub package: Option<Text>,
    pub concepts: Vec<Concept>,
    pub owners: Vec<Owner>,
    pub distinct_candidates: Vec<Candidate>,
    pub value_holders: Vec<Holder>,
    pub problems: Vec<Problem>,
}

#[derive(Clone, Debug)]
pub struct SitePlace {
    pub file: Text,
    pub line: usize,
    pub column: usize,
    pub declaration: Option<Text>,
    pub concept: Option<Text>,
}

#[derive(Clone, Debug)]
pub struct Comparison {
    pub site: SitePlace,
    pub values: Vec<OwnedValue>,
    pub excluded: Vec<Text>,
}

#[derive(Clone, Debug)]
pub struct Unowned {
    pub file: Text,
    pub start: u32,
    pub line: usize,
    pub column: usize,
    pub concept: Option<Text>,
    pub values: Vec<OwnedValue>,
}

#[derive(Clone, Debug, Default)]
pub struct Settled {
    pub problems: Vec<Problem>,
    pub unowned: Vec<Unowned>,
}

#[derive(Clone, Debug)]
pub struct SiteOutcome {
    pub comparison: Option<Comparison>,
    pub fallback: Settled,
}

#[derive(Clone, Debug)]
pub struct FileFacts {
    pub file: Text,
    pub values: Vec<String>,
    pub imports: Vec<Text>,
}

#[derive(Clone, Debug)]
pub struct MissingTag {
    pub file: Text,
    pub line: usize,
    pub column: usize,
    pub fix: Option<Fix>,
    pub name: Text,
    pub concept: String,
    pub blocker: Option<Known>,
    pub text: Text,
}

#[derive(Clone, Debug)]
pub struct DerivedTag {
    pub file: Text,
    pub line: usize,
    pub column: usize,
    pub fix: Option<Fix>,
}

#[derive(Clone, Debug, Default)]
pub struct TagChanges {
    pub missing: Vec<MissingTag>,
    pub derived: Vec<DerivedTag>,
}

#[derive(Clone, Debug, Default)]
pub struct ProjectFacts {
    pub files: Vec<Text>,
    pub owner_scan: OwnerScan,
    pub problems: Vec<Problem>,
    pub sites: Vec<SiteOutcome>,
    pub literals: Vec<FileFacts>,
    pub tag_changes: TagChanges,
}

#[derive(Clone, Debug)]
pub struct ConceptDetail {
    pub concept: Concept,
    pub values: Vec<OwnedValue>,
    pub properties: Vec<String>,
}

#[derive(Clone, Debug, Default)]
pub struct Accepted {
    pub any_text: bool,
    pub any_number: bool,
    pub values: Vec<OwnedValue>,
}

impl Accepted {
    pub fn holds_all(&self, values: &[OwnedValue]) -> bool {
        values.iter().all(|value| {
            let holds_kind = match value {
                OwnedValue::Text(_) => self.any_text,
                OwnedValue::Number(_) => self.any_number,
            };
            holds_kind || self.values.contains(value)
        })
    }
}

#[derive(Clone, Debug)]
pub struct LooseLiteral {
    pub file: Text,
    pub line: usize,
    pub column: usize,
    pub value: OwnedValue,
    pub expected_type: String,
    pub accepted: Accepted,
}

#[derive(Clone, Debug, Default)]
pub struct ReportFacts {
    pub owner_scan: OwnerScan,
    pub concepts: Vec<ConceptDetail>,
    pub literals: Vec<LooseLiteral>,
    pub dependencies: Vec<String>,
}
