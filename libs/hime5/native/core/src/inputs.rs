use rustc_hash::FxHashSet;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct Listing {
    pub files: Vec<String>,
    pub generated: FxHashSet<String>,
    pub configs: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Dependency {
    pub specifier: String,
    pub declarations: String,
    pub is_marked: bool,
    pub mentions_owner: bool,
}

#[derive(Debug, Deserialize)]
pub struct Package {
    pub directory: String,
    pub name: Option<String>,
    pub dependencies: Vec<Dependency>,
}

#[derive(Debug, Deserialize)]
pub struct Packages {
    pub packages: Vec<Package>,
    pub configs: Vec<usize>,
}

pub trait Inputs: Send + Sync {
    fn listing(&self, root: &str) -> Listing;
    fn packages(&self, root: &str, configs: &[String]) -> Packages;
    fn outline(&self, text: &str) -> Option<String>;
}
