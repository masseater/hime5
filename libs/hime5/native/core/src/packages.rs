use std::collections::VecDeque;
use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use rustc_hash::{FxHashMap, FxHashSet};
use tsrs_core::tspath;
use tsrs_vfs::osvfs;

use crate::jsdoc::OWNER_MARKER;
use crate::manifest::{Json, Manifest};
use crate::paths;
use crate::strings;
use crate::syntax::{NODE_MODULES, is_declaration_path};

const PACKAGE_JSON: &str = "package.json";
const NODE_MODULES_DIRECTORY: &str = "node_modules";
const TYPES_CONDITION: &str = "types";
const DEFAULT_CONDITION: &str = "default";
const TYPES_SCOPE: &str = "@types/";
const DECLARATION_SUFFIXES: [&str; 9] = [
    ".d.ts", ".d.mts", ".d.cts", ".ts", ".tsx", ".mts", ".mtsx", ".cts", ".ctsx",
];
const SCRIPT_SUFFIXES: [(&str, &str); 3] =
    [(".js", ".d.ts"), (".mjs", ".d.mts"), (".cjs", ".d.cts")];

struct Memo<V> {
    slots: Mutex<FxHashMap<Box<str>, Arc<OnceLock<V>>>>,
}

impl<V> Default for Memo<V> {
    fn default() -> Self {
        Self {
            slots: Mutex::default(),
        }
    }
}

impl<V: Clone> Memo<V> {
    fn get(&self, key: &str, make: impl FnOnce() -> V) -> V {
        let slot = {
            let mut slots = self.slots.lock().unwrap_or_else(PoisonError::into_inner);
            if let Some(slot) = slots.get(key) {
                Arc::clone(slot)
            } else {
                let slot = Arc::default();
                slots.insert(key.into(), Arc::clone(&slot));
                slot
            }
        };
        slot.get_or_init(make).clone()
    }
}

#[derive(Clone, Debug)]
pub struct Dependency {
    pub specifier: Arc<str>,
    pub declarations: Arc<str>,
    pub directory: Arc<str>,
}

#[derive(Default)]
pub struct Packages {
    manifests: Memo<Option<Arc<Manifest>>>,
    dependencies: Memo<Arc<[Dependency]>>,
    entries: Memo<Arc<[Dependency]>>,
    declaring: Memo<bool>,
    required: Memo<Arc<[Arc<str>]>>,
    marked: Memo<bool>,
    mentioning: Memo<bool>,
}

struct Target<'json> {
    condition: &'json str,
    file: &'json str,
}

fn targets_in<'json>(value: &'json Json, condition: &'json str, found: &mut Vec<Target<'json>>) {
    match value {
        Json::Text(file) => {
            found.push(Target {
                condition,
                file: file.strip_prefix("./").unwrap_or(file),
            });
        }
        Json::List(items) => {
            for item in items {
                targets_in(item, condition, found);
            }
        }
        Json::Map(entries) => {
            for (key, item) in entries {
                targets_in(item, key, found);
            }
        }
        Json::Other => {}
    }
}

fn subpaths_of(exports: &Json) -> Vec<(&str, &Json)> {
    match exports {
        Json::Map(entries) if entries.iter().all(|(key, _)| key.starts_with('.')) => entries
            .iter()
            .map(|(key, value)| (key.as_str(), value))
            .collect(),
        _ => vec![(".", exports)],
    }
}

fn declarations_candidate(directory: &str, path: &str) -> Option<String> {
    let is_declaration = DECLARATION_SUFFIXES
        .iter()
        .any(|suffix| path.ends_with(suffix));
    let declarations = if is_declaration {
        Some(path.to_owned())
    } else {
        SCRIPT_SUFFIXES.iter().find_map(|(suffix, declaration)| {
            path.strip_suffix(suffix)
                .map(|stem| format!("{stem}{declaration}"))
        })
    };
    declarations.map(|path| tspath::normalize_path(&format!("{directory}/{path}")))
}

fn real_path(path: &str) -> Option<Arc<str>> {
    Path::new(path)
        .exists()
        .then(|| osvfs::fs().realpath(path).into())
}

fn first_declarations_among(directory: &str, paths: &[&str]) -> Option<Arc<str>> {
    paths
        .iter()
        .filter_map(|path| declarations_candidate(directory, path))
        .find_map(|candidate| real_path(&candidate))
}

fn import_name_of(package: &str) -> String {
    let Some(unscoped) = package.strip_prefix(TYPES_SCOPE) else {
        return package.to_owned();
    };
    match unscoped.split_once("__") {
        Some((scope, name)) => format!("@{scope}/{name}"),
        None => unscoped.to_owned(),
    }
}

fn subpath_entries(name: &str, directory: &Arc<str>, exports: &Json) -> Vec<Dependency> {
    let mut found = Vec::new();
    for (subpath, value) in subpaths_of(exports) {
        if subpath == "./package.json" || subpath.contains('*') {
            continue;
        }
        let mut targets = Vec::new();
        targets_in(value, DEFAULT_CONDITION, &mut targets);
        let typed = targets
            .iter()
            .find(|target| target.condition == TYPES_CONDITION);
        let paths: Vec<&str> = typed
            .into_iter()
            .chain(targets.first())
            .map(|target| target.file)
            .collect();
        if let Some(declarations) = first_declarations_among(directory, &paths) {
            found.push(Dependency {
                specifier: format!("{name}{}", &subpath[1..]).into(),
                declarations,
                directory: Arc::clone(directory),
            });
        }
    }
    found
}

fn entries_of(package: &str, directory: &Arc<str>, manifest: &Manifest) -> Vec<Dependency> {
    let name = import_name_of(package);
    let mut entries = manifest.exports.as_ref().map_or_else(Vec::new, |exports| {
        subpath_entries(&name, directory, exports)
    });
    if entries.iter().any(|entry| *entry.specifier == *name) {
        return entries;
    }
    let paths: Vec<&str> = [&manifest.types, &manifest.typings, &manifest.main]
        .into_iter()
        .filter_map(Option::as_deref)
        .collect();
    if let Some(declarations) = first_declarations_among(directory, &paths) {
        let specifier = name.into();
        entries.insert(
            0,
            Dependency {
                specifier,
                declarations,
                directory: Arc::clone(directory),
            },
        );
    }
    entries
}

fn mentions_marker(path: &Path) -> bool {
    fs::read(path).is_ok_and(|text| memchr::memmem::find(&text, OWNER_MARKER.as_bytes()).is_some())
}

fn declares_marker(directory: &Path) -> bool {
    let Ok(items) = fs::read_dir(directory) else {
        return false;
    };
    let mut directories = Vec::new();
    for item in items.flatten() {
        let name = item.file_name();
        let Ok(kind) = item.file_type() else {
            continue;
        };
        let path = item.path();
        if kind.is_dir() || kind.is_symlink() && path.is_dir() {
            if name != NODE_MODULES_DIRECTORY {
                directories.push(path);
            }
        } else if name.to_str().is_some_and(is_declaration_path) && mentions_marker(&path) {
            return true;
        }
    }
    directories
        .iter()
        .any(|directory| declares_marker(directory))
}

fn installed_directory_of(name: &str, from: &str) -> Option<Arc<str>> {
    let mut directory = from;
    loop {
        let candidate = format!("{directory}/{NODE_MODULES_DIRECTORY}/{name}");
        if Path::new(&candidate).is_dir() {
            return real_path(&candidate);
        }
        directory = paths::above(directory)?;
    }
}

impl Packages {
    pub fn manifest(&self, directory: &str) -> Option<Arc<Manifest>> {
        self.manifests.get(directory, || {
            let text = fs::read(format!("{directory}/{PACKAGE_JSON}")).ok()?;
            serde_json::from_slice(&text).ok().map(Arc::new)
        })
    }

    pub fn directory_above(directory: &str, root: &str) -> String {
        let mut found = directory;
        while !Path::new(&format!("{found}/{PACKAGE_JSON}")).is_file() {
            let Some(above) = paths::above(found) else {
                return root.to_owned();
            };
            found = above;
        }
        if paths::relative(root, found).starts_with("..") {
            root.to_owned()
        } else {
            found.to_owned()
        }
    }

    fn entries_of_dependency(&self, name: &str, package_directory: &str) -> Arc<[Dependency]> {
        let link = format!("{package_directory}/{NODE_MODULES_DIRECTORY}/{name}");
        let Some(directory) = real_path(&link) else {
            return Arc::default();
        };
        self.entries.get(&format!("{name}\n{directory}"), || {
            self.manifest(&directory)
                .map_or_else(Arc::default, |manifest| {
                    entries_of(name, &directory, &manifest).into()
                })
        })
    }

    pub fn dependencies_of(&self, package_directory: &str) -> Arc<[Dependency]> {
        self.dependencies.get(package_directory, || {
            let Some(manifest) = self.manifest(package_directory) else {
                return Arc::default();
            };
            let mut seen = FxHashSet::default();
            let mut entries: Vec<Dependency> = Vec::new();
            for name in manifest.declared() {
                for entry in self.entries_of_dependency(name, package_directory).iter() {
                    if seen.insert(Arc::clone(&entry.specifier)) {
                        entries.push(entry.clone());
                    }
                }
            }
            entries.sort_by(|left, right| strings::compare(&left.specifier, &right.specifier));
            entries.into()
        })
    }

    fn declares(&self, directory: &str) -> bool {
        self.declaring
            .get(directory, || declares_marker(Path::new(directory)))
    }

    fn required_by(&self, directory: &str) -> Arc<[Arc<str>]> {
        self.required.get(directory, || {
            let Some(manifest) = self.manifest(directory) else {
                return Arc::default();
            };
            let mut found: Vec<Arc<str>> = manifest
                .runtime()
                .filter_map(|name| installed_directory_of(name, directory))
                .collect();
            found.sort_unstable();
            found.dedup();
            found.into()
        })
    }

    fn reaches_marker(&self, start: &Arc<str>) -> bool {
        let mut seen = FxHashSet::from_iter([Arc::clone(start)]);
        let mut pending = VecDeque::from([Arc::clone(start)]);
        while let Some(directory) = pending.pop_front() {
            if self.declares(&directory) {
                return true;
            }
            for next in self.required_by(&directory).iter() {
                if seen.insert(Arc::clone(next)) {
                    pending.push_back(Arc::clone(next));
                }
            }
        }
        false
    }

    pub fn is_marked(&self, dependency: &Dependency) -> bool {
        let directory = &dependency.directory;
        !directory.contains(NODE_MODULES)
            || self
                .marked
                .get(directory, || self.reaches_marker(directory))
    }

    pub fn mentions_owner(&self, dependency: &Dependency) -> bool {
        let directory = &dependency.directory;
        if directory.contains(NODE_MODULES) && !self.declares(directory) {
            return false;
        }
        let path = &dependency.declarations;
        self.mentioning
            .get(path, || mentions_marker(Path::new(&**path)))
    }
}

#[cfg(test)]
mod tests {
    use super::declarations_candidate;

    #[test]
    fn keeps_the_drive_letter_that_a_directory_starts_with() {
        let found = declarations_candidate("C:/repository/node_modules/effect", "dist/index.mjs");
        assert_eq!(
            found.as_deref(),
            Some("C:/repository/node_modules/effect/dist/index.d.mts")
        );
    }
}
