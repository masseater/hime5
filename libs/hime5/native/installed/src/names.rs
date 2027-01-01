use std::fs;
use std::path::Path;

use hime5_facts::paths;
use serde_json::Value;

use crate::manifest::without_mark;

const MANIFEST: &str = "package.json";

type Fits = fn(&Value) -> bool;

const FIELDS: [(&str, Fits); 20] = [
    ("version", Value::is_string),
    ("private", Value::is_boolean),
    ("description", Value::is_string),
    ("keywords", is_text_or_texts),
    ("homepage", Value::is_string),
    ("repository", is_repository),
    ("files", is_texts),
    ("types", Value::is_string),
    ("typings", Value::is_string),
    ("bin", is_bin),
    ("publishConfig", is_publish_config),
    ("native", is_native),
    ("scripts", is_text_map),
    ("engines", is_text_map),
    ("dependencies", is_text_map),
    ("devDependencies", is_text_map),
    ("peerDependencies", is_text_map),
    ("optionalDependencies", is_text_map),
    ("peerDependenciesMeta", is_peer_meta),
    ("pnpm", Value::is_object),
];

fn is_texts(value: &Value) -> bool {
    value
        .as_array()
        .is_some_and(|items| items.iter().all(Value::is_string))
}

fn is_text_or_texts(value: &Value) -> bool {
    value.is_string() || is_texts(value)
}

fn is_text_map(value: &Value) -> bool {
    value
        .as_object()
        .is_some_and(|fields| fields.values().all(Value::is_string))
}

fn is_bin(value: &Value) -> bool {
    value.is_string() || is_text_map(value)
}

fn has(value: &Value, field: &str, fits: Fits) -> bool {
    value.get(field).is_some_and(fits)
}

fn may_have(value: &Value, field: &str, fits: Fits) -> bool {
    value.is_object() && value.get(field).is_none_or(fits)
}

fn is_repository(value: &Value) -> bool {
    value.is_string()
        || has(value, "url", Value::is_string) && may_have(value, "directory", Value::is_string)
}

fn is_publish_config(value: &Value) -> bool {
    may_have(value, "bin", is_bin)
}

fn is_native(value: &Value) -> bool {
    has(value, "binary", Value::is_string)
        && has(value, "targets", is_texts)
        && may_have(value, "executable", Value::is_boolean)
}

fn is_peer_meta(value: &Value) -> bool {
    value.as_object().is_some_and(|peers| {
        peers
            .values()
            .all(|peer| may_have(peer, "optional", Value::is_boolean))
    })
}

fn package_name(text: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(without_mark(text));
    let mut manifest = serde_json::from_str(&text).ok()?;
    let fits = FIELDS
        .iter()
        .all(|(field, fits)| may_have(&manifest, field, *fits));
    let Value::String(name) = manifest.get_mut("name").filter(|_| fits)?.take() else {
        return None;
    };
    Some(name)
}

#[must_use]
pub fn package_names<'listing>(
    root: &Path,
    listed: impl IntoIterator<Item = &'listing str>,
) -> Vec<String> {
    listed
        .into_iter()
        .filter(|file| paths::base_name(file) == MANIFEST)
        .filter_map(|file| fs::read(root.join(file)).ok())
        .filter_map(|bytes| package_name(&bytes))
        .collect()
}
