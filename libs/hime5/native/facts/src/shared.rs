use std::collections::BTreeMap;

use rustc_hash::FxHashMap;

#[derive(Clone, Debug)]
pub struct SharedConstant {
    pub package: String,
    pub name: String,
}

#[derive(Debug, Default)]
pub struct SharedConstants(FxHashMap<String, Vec<SharedConstant>>);

impl TryFrom<String> for SharedConstants {
    type Error = serde_json::Error;

    fn try_from(json: String) -> Result<Self, Self::Error> {
        let packages: BTreeMap<String, BTreeMap<String, String>> = serde_json::from_str(&json)?;
        let mut by_text: FxHashMap<String, Vec<SharedConstant>> = FxHashMap::default();
        for (package, constants) in packages {
            for (name, text) in constants {
                by_text.entry(text).or_default().push(SharedConstant {
                    package: package.clone(),
                    name,
                });
            }
        }
        Ok(Self(by_text))
    }
}

impl SharedConstants {
    #[must_use]
    pub fn named(&self, text: &str) -> &[SharedConstant] {
        self.0.get(text).map_or(&[], Vec::as_slice)
    }
}
