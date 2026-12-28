use serde::Deserialize;

pub use vpa_lintframe::{Context, Finding, NoOptions, Refused, Rule, plugin};

pub type Read = ConceptList;

#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum Value {
    Text(String),
    Number(f64),
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Concept {
    pub id: String,
    pub name: String,
    pub file: String,
    pub line: u32,
    pub column: u32,
    pub package: Option<String>,
    pub upstream: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Owner {
    pub id: String,
    pub name: String,
    pub file: String,
    pub line: u32,
    pub column: u32,
    pub package: Option<String>,
    pub upstream: bool,
    pub values: Vec<Value>,
    pub distinct_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConceptList {
    pub concepts: Vec<Concept>,
    pub owners: Vec<Owner>,
}
