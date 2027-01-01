use std::fmt;
use std::sync::Arc;

use rustc_hash::FxHashSet;
use serde::Serialize;

use crate::place::{Place, Text};
use crate::rule::Rule;
use crate::value::{OwnedValue, Value, has_text};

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
pub struct CopyProblem {
    pub problem: Problem,
    pub declared: Option<Place>,
}

#[derive(Clone, Debug)]
pub struct Concept {
    pub key: Text,
    pub id: Text,
    pub name: Text,
    pub place: Place,
    pub package: Option<Text>,
    pub upstream: bool,
}

pub fn distinct_concepts<'facts>(
    concepts: impl IntoIterator<Item = &'facts Concept>,
) -> impl Iterator<Item = &'facts Concept> {
    let mut upstream = FxHashSet::default();
    concepts.into_iter().filter(move |concept| {
        !concept.upstream || upstream.insert((&concept.package, &concept.id, &concept.name))
    })
}

pub fn describe_concepts<'facts>(concepts: impl IntoIterator<Item = &'facts Concept>) -> String {
    distinct_concepts(concepts)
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
    pub derived_from: Vec<Text>,
    pub is_hidden: bool,
    pub is_widened: bool,
}

#[derive(Clone, Debug, Default)]
pub struct OwnerScan {
    pub packages: Vec<String>,
    pub concepts: Vec<Concept>,
    pub owners: Vec<Owner>,
    pub problems: Vec<Problem>,
}

#[derive(Clone, Debug)]
pub struct Declared {
    pub key: Text,
    pub place: Place,
}

#[derive(Clone, Debug)]
pub enum Naming {
    Untagged,
    Tagged(Text),
    Concept(Text),
}

impl Naming {
    #[must_use]
    pub const fn is_concept(&self) -> bool {
        matches!(self, Self::Concept(_))
    }
}

#[derive(Clone, Debug)]
pub struct ValueSite {
    pub place: Place,
    pub start: u32,
    pub declared: Option<Declared>,
    pub naming: Naming,
    pub values: Vec<OwnedValue>,
    pub built_from: Vec<Text>,
}

impl ValueSite {
    #[must_use]
    pub fn is_built_from(&self, other: &Self) -> bool {
        let declared = other.declared.as_ref();
        declared.is_some_and(|declared| self.built_from.contains(&declared.key))
    }

    #[must_use]
    pub fn may_restate(&self, shared: &[OwnedValue], declared_in: &Text) -> bool {
        has_text(shared)
            || matches!(self.naming, Naming::Untagged) && self.place.file == *declared_in
    }
}

#[derive(Clone, Debug)]
pub enum Fallback {
    Nothing,
    Source(Problem),
    Dependency(Problem),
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
}

#[derive(Clone, Debug)]
pub struct FileFacts {
    pub file: Text,
    pub values: Vec<String>,
    pub imports: Vec<Text>,
}

#[derive(Clone, Debug)]
pub struct NewTag {
    pub concept: String,
    pub fix: Fix,
}

#[derive(Clone, Debug)]
pub enum TagFix {
    Missing(Option<NewTag>),
    Written(Option<Fix>),
}

#[derive(Clone, Debug)]
pub struct TagProblem {
    pub place: Place,
    pub message: String,
    pub fix: TagFix,
}

#[derive(Clone, Debug, Default)]
pub struct ProjectFacts {
    pub files: Vec<Text>,
    pub owner_scan: OwnerScan,
    pub problems: Vec<Problem>,
    pub copies: Vec<CopyProblem>,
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
pub enum Role {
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

impl fmt::Display for Role {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.serialize(formatter)
    }
}

#[derive(Clone, Debug)]
pub struct Use {
    pub concept: Text,
    pub place: Place,
    pub role: Role,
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
    pub declared: Option<Text>,
    pub value: OwnedValue,
    pub expected_type: String,
    pub accepted: Accepted,
    pub scope: Arc<Scope>,
}

#[derive(Clone, Debug, Default)]
pub struct ReportFacts {
    pub concepts: Vec<ConceptDetail>,
    pub literals: Vec<LooseLiteral>,
    pub uses: Vec<Use>,
}
