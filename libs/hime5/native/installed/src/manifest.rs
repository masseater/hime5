use std::fmt;

use serde::Deserialize;
use serde::de::{Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};

const BYTE_ORDER_MARK: &[u8] = b"\xEF\xBB\xBF";

pub fn without_mark(text: &[u8]) -> &[u8] {
    text.strip_prefix(BYTE_ORDER_MARK).unwrap_or(text)
}

#[derive(Clone, Debug, Default)]
pub enum Json {
    #[default]
    Other,
    Text(String),
    List(Vec<Self>),
    Map(Vec<(String, Self)>),
}

fn put(entries: &mut Vec<(String, Json)>, key: String, value: Json) {
    match entries.iter_mut().find(|(held, _)| *held == key) {
        Some((_, held)) => *held = value,
        None => entries.push((key, value)),
    }
}

struct JsonVisitor;

impl<'de> Visitor<'de> for JsonVisitor {
    type Value = Json;

    fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("a JSON value")
    }

    fn visit_bool<E>(self, _: bool) -> Result<Json, E> {
        Ok(Json::Other)
    }

    fn visit_i64<E>(self, _: i64) -> Result<Json, E> {
        Ok(Json::Other)
    }

    fn visit_u64<E>(self, _: u64) -> Result<Json, E> {
        Ok(Json::Other)
    }

    fn visit_f64<E>(self, _: f64) -> Result<Json, E> {
        Ok(Json::Other)
    }

    fn visit_unit<E>(self) -> Result<Json, E> {
        Ok(Json::Other)
    }

    fn visit_str<E>(self, text: &str) -> Result<Json, E> {
        Ok(Json::Text(text.to_owned()))
    }

    fn visit_string<E>(self, text: String) -> Result<Json, E> {
        Ok(Json::Text(text))
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut items: A) -> Result<Json, A::Error> {
        let mut list = Vec::new();
        while let Some(item) = items.next_element()? {
            list.push(item);
        }
        Ok(Json::List(list))
    }

    fn visit_map<A: MapAccess<'de>>(self, mut fields: A) -> Result<Json, A::Error> {
        let mut entries = Vec::new();
        while let Some((key, value)) = fields.next_entry()? {
            put(&mut entries, key, value);
        }
        Ok(Json::Map(entries))
    }
}

impl<'de> Deserialize<'de> for Json {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(JsonVisitor)
    }
}

#[derive(Clone, Debug, Default)]
pub struct Manifest {
    pub name: Option<String>,
    pub exports: Option<Json>,
    pub types: Option<String>,
    pub typings: Option<String>,
    pub main: Option<String>,
    pub dependencies: Vec<(String, String)>,
    pub development: Vec<(String, String)>,
    pub peers: Vec<(String, String)>,
    pub optional: Vec<(String, String)>,
}

fn text_in(value: Json) -> Option<String> {
    match value {
        Json::Text(text) => Some(text),
        _ => None,
    }
}

fn ranges_in(value: Json) -> Vec<(String, String)> {
    match value {
        Json::Map(entries) => entries
            .into_iter()
            .filter_map(|(name, range)| Some((name, text_in(range)?)))
            .collect(),
        _ => Vec::new(),
    }
}

struct ManifestVisitor;

impl<'de> Visitor<'de> for ManifestVisitor {
    type Value = Manifest;

    fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("a package manifest")
    }

    fn visit_map<A: MapAccess<'de>>(self, mut fields: A) -> Result<Manifest, A::Error> {
        let mut manifest = Manifest::default();
        while let Some(key) = fields.next_key::<String>()? {
            match key.as_str() {
                "name" => manifest.name = text_in(fields.next_value()?),
                "exports" => manifest.exports = Some(fields.next_value()?),
                "types" => manifest.types = text_in(fields.next_value()?),
                "typings" => manifest.typings = text_in(fields.next_value()?),
                "main" => manifest.main = text_in(fields.next_value()?),
                "dependencies" => manifest.dependencies = ranges_in(fields.next_value()?),
                "devDependencies" => manifest.development = ranges_in(fields.next_value()?),
                "peerDependencies" => manifest.peers = ranges_in(fields.next_value()?),
                "optionalDependencies" => manifest.optional = ranges_in(fields.next_value()?),
                _ => {
                    fields.next_value::<IgnoredAny>()?;
                }
            }
        }
        Ok(manifest)
    }
}

impl<'de> Deserialize<'de> for Manifest {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_map(ManifestVisitor)
    }
}

impl Manifest {
    pub fn declared_outside_workspace(&self) -> Vec<&str> {
        let mut found: Vec<(&str, &str)> = Vec::new();
        for (name, range) in self
            .dependencies
            .iter()
            .chain(&self.development)
            .chain(&self.peers)
            .chain(&self.optional)
        {
            match found.iter_mut().find(|(held, _)| held == name) {
                Some((_, held)) => *held = range,
                None => found.push((name, range)),
            }
        }
        found
            .into_iter()
            .filter(|(_, range)| !range.starts_with("workspace:"))
            .map(|(name, _)| name)
            .collect()
    }

    pub fn declared_names(&self) -> impl Iterator<Item = &str> {
        self.runtime()
            .chain(self.development.iter().map(|(name, _)| name.as_str()))
    }

    pub fn runtime(&self) -> impl Iterator<Item = &str> {
        self.dependencies
            .iter()
            .chain(&self.peers)
            .chain(&self.optional)
            .map(|(name, _)| name.as_str())
    }
}
