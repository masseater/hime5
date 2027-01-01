use std::fmt;
use std::sync::Arc;

use serde::Serialize;

use crate::place::{Place, Text};
use crate::rule::Rule;
use crate::value::{OwnedValue, Value};

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Fix {
    pub start: u32,
    pub end: u32,
    pub text: String,
}

#[derive(Clone, Debug)]
pub struct Problem {
    pub place: Place,
    pub rule: Rule,
    pub message: String,
}

#[derive(Clone, Debug)]
pub struct Concept {
    pub key: Text,
    pub id: Text,
    pub name: Text,
    pub place: Place,
    pub package: Option<Text>,
    pub upstream: bool,
    pub is_hidden: bool,
}

pub fn describe_concepts<'facts>(concepts: impl IntoIterator<Item = &'facts Concept>) -> String {
    concepts
        .into_iter()
        .map(
            |Concept {
                 id, name, place, ..
             }| format!("{id} ({name}) at {}", place.line_text()),
        )
        .collect::<Vec<_>>()
        .join(", ")
}

#[derive(Clone, Debug)]
pub struct Owner {
    pub concept: Concept,
    pub values: Vec<OwnedValue>,
    pub distinct_reason: Option<String>,
    pub derived_from: Vec<Text>,
}

#[derive(Clone, Debug)]
pub struct ConceptValues {
    pub concept: Concept,
    pub values: Vec<OwnedValue>,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ConceptKind {
    Const,
    Type,
}

#[derive(Clone, Debug)]
pub struct Candidate {
    pub concept: Concept,
    pub values: Vec<OwnedValue>,
    pub kind: ConceptKind,
    pub reason: String,
}

#[derive(Clone, Debug, Default)]
pub struct OwnerScan {
    pub packages: Vec<String>,
    pub concepts: Vec<Concept>,
    pub owners: Vec<Owner>,
    pub distinct_candidates: Vec<Candidate>,
    pub value_holders: Vec<ConceptValues>,
    pub problems: Vec<Problem>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Standing {
    Free,
    Owner,
    Distinct,
}

#[derive(Clone, Debug)]
pub struct Declared {
    pub key: Text,
    pub place: Place,
}

#[derive(Clone, Debug)]
pub struct ValueSite {
    pub place: Place,
    pub start: u32,
    pub declared: Option<Declared>,
    pub concept: Option<Text>,
    pub standing: Standing,
    pub values: Vec<OwnedValue>,
}

#[derive(Clone, Debug)]
pub enum Fallback {
    Nothing,
    Problem(Problem),
    Unmatched,
}

#[derive(Clone, Debug)]
pub struct SiteOutcome {
    pub site: ValueSite,
    pub compared: Vec<OwnedValue>,
    pub fallback: Fallback,
}

#[derive(Clone, Debug)]
pub struct TextConstant {
    pub place: Place,
    pub name: Text,
    pub concept: Option<Text>,
    pub text: Text,
    pub is_distinct: bool,
}

#[derive(Clone, Debug)]
pub struct FileFacts {
    pub file: Text,
    pub values: Vec<String>,
    pub imports: Vec<Text>,
}

#[derive(Clone, Debug)]
pub enum TagChange {
    Add { concept: String, fix: Fix },
    Remove(Fix),
}

#[derive(Clone, Debug)]
pub struct TagProblem {
    pub place: Place,
    pub message: String,
    pub is_missing: bool,
    pub change: Option<TagChange>,
}

#[derive(Clone, Debug, Default)]
pub struct ProjectFacts {
    pub files: Vec<Text>,
    pub owner_scan: OwnerScan,
    pub problems: Vec<Problem>,
    pub tags: Vec<TagProblem>,
    pub sites: Vec<SiteOutcome>,
    pub texts: Vec<TextConstant>,
    pub literals: Vec<FileFacts>,
}

#[derive(Clone, Debug)]
pub struct ConceptDetail {
    pub concept: Concept,
    pub values: Vec<OwnedValue>,
    pub single: Option<OwnedValue>,
    pub properties: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SlotKind {
    ElementAccess,
    BinaryOffset,
    Multiplicative,
    Comparison,
    Fallback,
    CallArgument,
    PropertyValue,
    Initializer,
    Other,
}

impl fmt::Display for SlotKind {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.serialize(formatter)
    }
}

#[derive(Clone, Debug)]
pub struct Use {
    pub concept: Text,
    pub place: Place,
    pub slot: SlotKind,
    pub label: Option<String>,
    pub enclosing: Option<String>,
    pub expression: String,
}

#[derive(Clone, Debug)]
pub struct Accepted {
    any_text: bool,
    any_number: bool,
    values: Vec<OwnedValue>,
}

impl Accepted {
    #[must_use]
    pub const fn new(any_text: bool, any_number: bool, values: Vec<OwnedValue>) -> Self {
        Self {
            any_text,
            any_number,
            values,
        }
    }

    #[must_use]
    pub const fn takes_any(&self, kind: Value<'_>) -> bool {
        match kind {
            Value::Text(_) => self.any_text,
            Value::Number(_) => self.any_number,
        }
    }

    #[must_use]
    pub fn holds_all(&self, values: &[OwnedValue]) -> bool {
        values
            .iter()
            .all(|value| self.takes_any(value.borrowed()) || self.values.contains(value))
    }
}

#[derive(Debug)]
pub struct Scope {
    pub directory: String,
    pub name: Option<String>,
    pub declared: Vec<String>,
}

impl Scope {
    #[must_use]
    pub fn can_import(&self, package: Option<&str>) -> bool {
        self.name.as_deref() == package
            || package.is_some_and(|name| self.declared.iter().any(|held| held == name))
    }
}

#[derive(Clone, Debug)]
pub struct LooseLiteral {
    pub place: Place,
    pub value: OwnedValue,
    pub expected_type: String,
    pub accepted: Accepted,
    pub scope: Arc<Scope>,
}

#[derive(Clone, Debug, Default)]
pub struct ReportFacts {
    pub owner_scan: OwnerScan,
    pub concepts: Vec<ConceptDetail>,
    pub literals: Vec<LooseLiteral>,
    pub uses: Vec<Use>,
}
