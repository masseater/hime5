use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use hime5_facts::paths::{self, NODE_MODULES, is_declaration_path};
use hime5_facts::{CONCEPT_MARKER, Scope};
use rayon::prelude::*;
use rustc_hash::{FxHashMap, FxHashSet};
use tsrs_core::tspath;

use crate::files::{Disk, Entry, Files};
use crate::manifest::{Json, Manifest, without_mark};

const PACKAGE_JSON: &str = "package.json";
const NODE_MODULES_DIRECTORY: &str = "node_modules";
const MODULE_FORMATS: [&str; 2] = ["import", "require"];
const COMMON_CONDITIONS: [&str; 3] = ["types", "node", "default"];
const INDEX_DECLARATIONS: &str = "index.d.ts";
const TYPES_SCOPE: &str = "@types/";
const DECLARATION_SUFFIXES: [&str; 9] = [
    ".d.ts", ".d.mts", ".d.cts", ".ts", ".tsx", ".mts", ".mtsx", ".cts", ".ctsx",
];
const SCRIPT_SUFFIXES: [(&str, &str); 3] =
    [(".js", ".d.ts"), (".mjs", ".d.mts"), (".cjs", ".d.cts")];
const FILES_AT_ONCE: usize = 24;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ModuleFormat {
    Import,
    Require,
}

pub struct Dependency {
    pub specifier: String,
    pub declarations: Vec<String>,
    pub is_marked: bool,
}

impl Dependency {
    #[must_use]
    pub fn root(&self) -> &str {
        &self.declarations[0]
    }

    pub fn loaded(&self, is_loaded: impl Fn(&str) -> bool) -> Vec<(Option<ModuleFormat>, &str)> {
        let declarations = self.declarations.iter().map(String::as_str);
        let loaded: Vec<&str> = declarations.filter(|path| is_loaded(path)).collect();
        match loaded[..] {
            [] => vec![(None, self.root())],
            [only] => vec![(None, only)],
            [import, .., require] => vec![
                (Some(ModuleFormat::Import), import),
                (Some(ModuleFormat::Require), require),
            ],
        }
    }
}

pub struct Packages {
    dependencies: Vec<Vec<Dependency>>,
    of_configs: Vec<usize>,
}

struct Installed {
    name: String,
    directory: String,
}

struct Declarations {
    specifier: String,
    paths: Vec<String>,
}

struct Reach {
    declares: bool,
    required: Vec<String>,
}

struct Direct {
    declarations: Vec<Vec<Declarations>>,
    reach: Option<Reach>,
}

struct Package {
    declares: bool,
    required: Vec<usize>,
}

#[derive(Default)]
struct PackageGraph {
    directories: Vec<String>,
    known: Vec<Option<Package>>,
    at: FxHashMap<String, usize>,
}

struct Installation {
    names: Vec<Vec<String>>,
    declarations: Vec<Vec<Vec<Declarations>>>,
    marks: Vec<bool>,
    at: FxHashMap<String, usize>,
}

fn is_installed(directory: &str) -> bool {
    directory.contains(NODE_MODULES)
}

fn holds(condition: &str, format: &str) -> bool {
    condition == format || COMMON_CONDITIONS.contains(&condition)
}

fn targets_in<'json>(value: &'json Json, format: &str, found: &mut Vec<&'json str>) {
    match value {
        Json::Text(file) => found.push(file.strip_prefix("./").unwrap_or(file)),
        Json::List(items) => {
            for item in items {
                targets_in(item, format, found);
            }
        }
        Json::Map(entries) => {
            for (_, item) in entries.iter().filter(|(key, _)| holds(key, format)) {
                targets_in(item, format, found);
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
            .filter(|(subpath, _)| *subpath != "./package.json" && !subpath.contains('*'))
            .collect(),
        _ => vec![(".", exports)],
    }
}

fn declaration_candidates(path: &str) -> Vec<String> {
    if DECLARATION_SUFFIXES
        .iter()
        .any(|suffix| path.ends_with(suffix))
    {
        return vec![path.to_owned()];
    }
    let beside = SCRIPT_SUFFIXES.iter().find_map(|(suffix, declaration)| {
        path.strip_suffix(suffix)
            .map(|stem| format!("{stem}{declaration}"))
    });
    beside.map_or_else(
        || {
            vec![
                format!("{path}.d.ts"),
                format!("{path}/{INDEX_DECLARATIONS}"),
            ]
        },
        |found| vec![found],
    )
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

impl PackageGraph {
    fn at(&mut self, directory: String) -> usize {
        if let Some(&at) = self.at.get(&directory) {
            return at;
        }
        let at = self.directories.len();
        self.at.insert(directory.clone(), at);
        self.directories.push(directory);
        self.known.push(None);
        at
    }

    fn put(&mut self, at: usize, reach: Reach) {
        let required = reach.required.into_iter();
        self.known[at] = Some(Package {
            declares: reach.declares,
            required: required.map(|directory| self.at(directory)).collect(),
        });
    }

    fn marks(&self) -> Vec<bool> {
        let mut marks: Vec<bool> = self
            .known
            .iter()
            .map(|package| package.as_ref().is_some_and(|package| package.declares))
            .collect();
        let mut is_settled = false;
        while !is_settled {
            is_settled = true;
            for (at, package) in self.known.iter().enumerate().rev() {
                let mut required = package.iter().flat_map(|package| &package.required);
                if !marks[at] && required.any(|&next| marks[next]) {
                    marks[at] = true;
                    is_settled = false;
                }
            }
        }
        marks
    }

    fn unknown_below(&self, starts: &[usize], marks: &[bool]) -> Vec<usize> {
        let mut unknown = Vec::new();
        let mut is_seen = vec![false; self.known.len()];
        let mut pending: Vec<usize> = starts.iter().copied().filter(|&at| !marks[at]).collect();
        while let Some(at) = pending.pop() {
            if std::mem::replace(&mut is_seen[at], true) {
                continue;
            }
            match &self.known[at] {
                Some(package) => pending.extend(&package.required),
                None => unknown.push(at),
            }
        }
        unknown
    }

    fn marks_of(&mut self, files: &impl Files, starts: &[usize]) -> Vec<bool> {
        loop {
            let marks = self.marks();
            let unknown = self.unknown_below(starts, &marks);
            if unknown.is_empty() {
                return marks;
            }
            let reaches: Vec<Reach> = unknown
                .par_iter()
                .with_max_len(1)
                .map(|&at| {
                    let directory = &self.directories[at];
                    let manifest = manifest_in(files, directory).unwrap_or_default();
                    reach_of(files, directory, &manifest)
                })
                .collect();
            for (at, reach) in unknown.into_iter().zip(reaches) {
                self.put(at, reach);
            }
        }
    }
}

impl Installation {
    fn of(files: &impl Files, locals: &[Vec<Installed>]) -> Self {
        let mut graph = PackageGraph::default();
        let mut names: Vec<Vec<String>> = Vec::new();
        for installed in locals.iter().flatten() {
            let at = graph.at(installed.directory.clone());
            names.resize_with(graph.directories.len(), Vec::new);
            if !names[at].contains(&installed.name) {
                names[at].push(installed.name.clone());
            }
        }
        let directs: Vec<Direct> = graph
            .directories
            .par_iter()
            .zip(&names)
            .with_max_len(1)
            .map(|(directory, names)| direct_in(files, directory, names))
            .collect();
        let mut starts = Vec::new();
        let mut declarations = Vec::new();
        for (at, direct) in directs.into_iter().enumerate() {
            declarations.push(direct.declarations);
            if let Some(reach) = direct.reach {
                starts.push(at);
                graph.put(at, reach);
            }
        }
        Self {
            names,
            declarations,
            marks: graph.marks_of(files, &starts),
            at: graph.at,
        }
    }

    fn dependencies_of(&self, local: &[Installed]) -> Vec<Dependency> {
        let mut seen = FxHashSet::default();
        let mut found = Vec::new();
        for installed in local {
            let at = self.at[&installed.directory];
            let names = self.names[at].iter();
            for (_, declarations) in names
                .zip(&self.declarations[at])
                .filter(|(name, _)| **name == installed.name)
            {
                for each in declarations {
                    if seen.insert(each.specifier.as_str()) {
                        found.push(Dependency {
                            specifier: each.specifier.clone(),
                            declarations: each.paths.clone(),
                            is_marked: self.marks[at] || !is_installed(&installed.directory),
                        });
                    }
                }
            }
        }
        found.sort_by(|left, right| left.specifier.cmp(&right.specifier));
        found
    }
}

fn manifest_in(files: &impl Files, directory: &str) -> Option<Manifest> {
    let text = files.read(&format!("{directory}/{PACKAGE_JSON}"))?;
    serde_json::from_slice(without_mark(&text)).ok()
}

fn names_of<'listing>(
    files: &impl Files,
    root: &str,
    listed: impl IntoIterator<Item = &'listing str>,
) -> Vec<String> {
    listed
        .into_iter()
        .filter(|file| paths::base_name(file) == PACKAGE_JSON)
        .filter_map(|file| manifest_in(files, paths::parent(&format!("{root}/{file}")))?.name)
        .collect()
}

#[must_use]
pub fn package_names<'listing>(
    root: &str,
    listed: impl IntoIterator<Item = &'listing str>,
) -> Vec<String> {
    names_of(&Disk, root, listed)
}

fn package_around(files: &impl Files, file: &str, root: &str) -> String {
    let mut found = paths::parent(file);
    while !files.is_file(&format!("{found}/{PACKAGE_JSON}")) {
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

#[must_use]
pub fn scope_around(file: &str, root: &str) -> Scope {
    let directory = package_around(&Disk, file, root);
    let manifest = manifest_in(&Disk, &directory).unwrap_or_default();
    Scope {
        declared: manifest.declared_names().map(str::to_owned).collect(),
        name: manifest.name,
        directory,
    }
}

fn local_in(files: &impl Files, directory: &str) -> Vec<Installed> {
    let manifest = manifest_in(files, directory).unwrap_or_default();
    let real = files.real(directory);
    let installed = real.iter().flat_map(|real| {
        manifest
            .declared_outside_workspace()
            .into_iter()
            .filter_map(|name| {
                Some(Installed {
                    name: name.to_owned(),
                    directory: installed_directory_of(files, name, real)?,
                })
            })
    });
    installed.collect()
}

fn real_path_in(files: &impl Files, directory: &str, path: &str) -> Option<String> {
    let whole = tspath::normalize_path(&format!("{directory}/{path}"));
    let below = whole
        .strip_prefix(directory)
        .and_then(|path| path.strip_prefix('/'));
    below.map_or_else(
        || files.real(&whole),
        |path| files.real_below(directory, path),
    )
}

fn first_declarations<'path>(
    files: &impl Files,
    directory: &str,
    paths: impl IntoIterator<Item = &'path str>,
) -> Option<String> {
    paths
        .into_iter()
        .flat_map(declaration_candidates)
        .find_map(|path| real_path_in(files, directory, &path))
}

fn declarations_of(
    files: &impl Files,
    package: &str,
    directory: &str,
    manifest: &Manifest,
) -> Vec<Declarations> {
    let name = import_name_of(package);
    let mut found: Vec<Declarations> = manifest
        .exports
        .iter()
        .flat_map(subpaths_of)
        .filter_map(|(subpath, value)| {
            let mut paths: Vec<String> = MODULE_FORMATS
                .iter()
                .filter_map(|format| {
                    let mut targets = Vec::new();
                    targets_in(value, format, &mut targets);
                    first_declarations(files, directory, targets)
                })
                .collect();
            paths.dedup();
            (!paths.is_empty()).then(|| Declarations {
                specifier: format!("{name}{}", &subpath[1..]),
                paths,
            })
        })
        .collect();
    if found.iter().all(|each| each.specifier != name) {
        let entries = [&manifest.types, &manifest.typings, &manifest.main];
        let named = entries.into_iter().filter_map(Option::as_deref);
        let entry = first_declarations(files, directory, named.chain([INDEX_DECLARATIONS]));
        found.extend(entry.map(|path| Declarations {
            specifier: name,
            paths: vec![path],
        }));
    }
    found
}

fn mentions_marker(files: &impl Files, paths: &[impl AsRef<Path>]) -> bool {
    let marker = memchr::memmem::Finder::new(CONCEPT_MARKER);
    let mut text = Vec::new();
    paths
        .iter()
        .any(|path| files.read_into(path.as_ref(), &mut text) && marker.find(&text).is_some())
}

fn is_named(path: &Path, is_wanted: impl FnOnce(&str) -> bool) -> bool {
    let name = path.file_name().and_then(OsStr::to_str);
    name.is_some_and(is_wanted)
}

fn declares_marker(files: &impl Files, directory: &str) -> bool {
    let mut directories = vec![PathBuf::from(directory)];
    while !directories.is_empty() {
        let entries: Vec<Vec<Entry>> = directories
            .par_iter()
            .map(|directory| files.entries(directory))
            .collect();
        directories.clear();
        let mut declarations = Vec::new();
        for entry in entries.into_iter().flatten() {
            if entry.is_directory {
                if !is_named(&entry.path, |name| name == NODE_MODULES_DIRECTORY) {
                    directories.push(entry.path);
                }
            } else if is_named(&entry.path, is_declaration_path) {
                declarations.push(entry.path);
            }
        }
        if declarations
            .par_chunks(FILES_AT_ONCE)
            .with_max_len(1)
            .any(|paths| mentions_marker(files, paths))
        {
            return true;
        }
    }
    false
}

fn installed_directory_of(files: &impl Files, name: &str, from: &str) -> Option<String> {
    let mut directory = from;
    loop {
        let found = files.real_below(directory, &format!("{NODE_MODULES_DIRECTORY}/{name}"));
        if let Some(found) = found.filter(|path| files.is_directory(path)) {
            return Some(found);
        }
        directory = paths::above(directory)?;
    }
}

fn reach_of(files: &impl Files, directory: &str, manifest: &Manifest) -> Reach {
    let declares = declares_marker(files, directory);
    let required = if declares {
        Vec::new()
    } else {
        manifest
            .runtime()
            .filter_map(|name| installed_directory_of(files, name, directory))
            .collect()
    };
    Reach { declares, required }
}

fn direct_in(files: &impl Files, directory: &str, names: &[String]) -> Direct {
    let manifest = manifest_in(files, directory).unwrap_or_default();
    let declarations: Vec<Vec<Declarations>> = names
        .iter()
        .map(|name| declarations_of(files, name, directory, &manifest))
        .collect();
    let has_declarations = declarations.iter().any(|found| !found.is_empty());
    let reach = (has_declarations && is_installed(directory))
        .then(|| reach_of(files, directory, &manifest));
    Direct {
        declarations,
        reach,
    }
}

impl Packages {
    #[must_use]
    pub fn on_disk(root: &str, configs: &[&str]) -> Self {
        Self::around(&Disk, root, configs)
    }

    fn around(files: &impl Files, root: &str, configs: &[&str]) -> Self {
        let mut directories: Vec<String> = Vec::new();
        let mut index_of = |config: &str| {
            let directory = package_around(files, config, root);
            let known = directories.iter().position(|held| *held == directory);
            known.unwrap_or_else(|| {
                directories.push(directory);
                directories.len() - 1
            })
        };
        let of_configs = configs.iter().map(|config| index_of(config)).collect();
        let locals: Vec<Vec<Installed>> = directories
            .par_iter()
            .with_max_len(1)
            .map(|directory| local_in(files, directory))
            .collect();
        let found = Installation::of(files, &locals);
        let dependencies = locals
            .into_iter()
            .map(|local| found.dependencies_of(&local))
            .collect();
        Self {
            dependencies,
            of_configs,
        }
    }

    #[must_use]
    pub fn of_config(&self, at: usize) -> &[Dependency] {
        &self.dependencies[self.of_configs[at]]
    }
}

#[cfg(test)]
mod tests {
    use super::{Packages, names_of};
    use crate::files::memory::Memory;

    fn lines_of(packages: &Packages) -> Vec<String> {
        let mut lines = Vec::new();
        for package in &packages.dependencies {
            for each in package {
                let marked = if each.is_marked { " marked" } else { "" };
                lines.push(format!(
                    "  {} {}{marked}",
                    each.specifier,
                    each.declarations.join(" ")
                ));
            }
        }
        lines
    }

    fn lines_around(files: &Memory, config: &str) -> Vec<String> {
        lines_of(&Packages::around(files, "/r", &[config]))
    }

    #[test]
    fn follows_a_direct_dependency_that_has_no_declarations() {
        let files = Memory::default()
            .with(
                "/r/package.json",
                r#"{"dependencies": {"bare": "1", "local": "1", "plugin": "1", "user": "1"}}"#,
            )
            .with(
                "/r/node_modules/plugin/package.json",
                r#"{"types": "i.d.ts", "dependencies": {"bare": "1"}}"#,
            )
            .with("/r/node_modules/plugin/i.d.ts", "")
            .with(
                "/r/node_modules/bare/package.json",
                r#"{"exports": {"./b.json": "./b.json"}, "dependencies": {"words": "1"}}"#,
            )
            .with("/r/node_modules/words/deep/w.d.ts", "/** @hime5 w */")
            .with(
                "/r/node_modules/user/package.json",
                r#"{"types": "i.d.ts", "peerDependencies": {"local": "1"}}"#,
            )
            .with("/r/node_modules/user/i.d.ts", "")
            .with_link("/r/node_modules/local", "../packages/local")
            .with(
                "/r/packages/local/package.json",
                r#"{"types": "i.d.ts", "dependencies": {"words": "1"}}"#,
            )
            .with("/r/packages/local/i.d.ts", "");
        assert_eq!(
            lines_around(&files, "/r/tsconfig.json"),
            [
                "  local /r/packages/local/i.d.ts marked",
                "  plugin /r/node_modules/plugin/i.d.ts marked",
                "  user /r/node_modules/user/i.d.ts marked",
            ]
        );
    }

    #[test]
    fn names_a_package_whatever_its_other_fields_hold() {
        let files = Memory::default()
            .with("/r/package.json", r#"{"private": true}"#)
            .with("/r/a/package.json", r#"{"name": "a", "native": true}"#)
            .with("/r/b/package.json", r#"{"name": "b", "homepage": null}"#)
            .with("/r/c/package.json", r#"{"name": 3}"#);
        let listed = ["package.json", "a/package.json", "b/package.json"]
            .into_iter()
            .chain(["b/index.ts", "c/package.json", "gone/package.json"]);
        assert_eq!(names_of(&files, "/r", listed), ["a", "b"]);
    }

    #[test]
    fn keeps_the_paths_of_a_manifest_inside_the_package() {
        let files = Memory::default()
            .with(
                "/r/package.json",
                r#"{"dependencies": {"a": "1", "b": "1", "c": "1", "d": "1"}}"#,
            )
            .with("/r/node_modules/a/package.json", r#"{"main": "/i.js"}"#)
            .with("/r/node_modules/a/i.d.ts", "")
            .with(
                "/r/node_modules/b/package.json",
                r#"{"types": "./gone/../i.d.ts"}"#,
            )
            .with("/r/node_modules/b/i.d.ts", "")
            .with(
                "/r/node_modules/c/package.json",
                r#"{"types": "link/../i.d.ts"}"#,
            )
            .with_link("/r/node_modules/c/link", "/r/other/deep")
            .with("/r/node_modules/c/i.d.ts", "")
            .with("/r/other/i.d.ts", "")
            .with("/r/other/deep/x.d.ts", "")
            .with(
                "/r/node_modules/d/package.json",
                r#"{"types": "\\lib\\i.d.ts"}"#,
            )
            .with("/r/node_modules/d/lib/i.d.ts", "")
            .with("/i.d.ts", "");
        assert_eq!(
            lines_around(&files, "/r/tsconfig.json"),
            [
                "  a /r/node_modules/a/i.d.ts",
                "  b /r/node_modules/b/i.d.ts",
                "  c /r/node_modules/c/i.d.ts",
                "  d /r/node_modules/d/lib/i.d.ts",
            ]
        );
    }

    #[test]
    fn finds_a_marker_before_it_goes_round_a_loop_of_links() {
        let files = Memory::default()
            .with("/r/package.json", r#"{"dependencies": {"a": "1"}}"#)
            .with("/r/node_modules/a/package.json", r#"{"types": "i.d.ts"}"#)
            .with("/r/node_modules/a/i.d.ts", "/** @hime5 a */")
            .with_link("/r/node_modules/a/t/x", "..")
            .with_link("/r/node_modules/a/t/y", "..");
        assert_eq!(
            lines_around(&files, "/r/tsconfig.json"),
            ["  a /r/node_modules/a/i.d.ts marked"]
        );
    }

    #[test]
    fn reads_the_packages_that_the_configurations_belong_to() {
        let files = Memory::default()
            .with(
                "/r/package.json",
                r#"{"name": "root", "devDependencies": {"a": "1", "@types/s__n": "1", "gone": "1"}}"#,
            )
            .with(
                "/r/b/package.json",
                r#"{"dependencies": {"c": "1", "d": "1"}}"#,
            )
            .with(
                "/r/node_modules/a/package.json",
                r#"{"exports": {".": "./a.js", "./x": {"types": "./x.d.ts", "default": "./x.js"}}}"#,
            )
            .with("/r/node_modules/a/a.d.ts", "export {}")
            .with("/r/node_modules/a/x.d.ts", "/** @hime5 x */")
            .with(
                "/r/node_modules/@types/s__n/package.json",
                r#"{"types": "index.d.ts"}"#,
            )
            .with("/r/node_modules/@types/s__n/index.d.ts", "export {}")
            .with(
                "/r/b/node_modules/c/package.json",
                r#"{"types": "c.d.ts", "dependencies": {"a": "1"}}"#,
            )
            .with("/r/b/node_modules/c/c.d.ts", "export {}")
            .with(
                "/r/b/node_modules/d/package.json",
                r#"{"main": "lib/d.mjs"}"#,
            )
            .with("/r/b/node_modules/d/lib/d.d.mts", "export {}");
        let configs = ["", "/b", "/b/test", "/e"].map(|at| format!("/r{at}/tsconfig.json"));
        let used: Vec<&str> = configs.iter().map(String::as_str).collect();
        let found = Packages::around(&files, "/r", &used);
        assert_eq!(
            lines_of(&found),
            [
                "  @s/n /r/node_modules/@types/s__n/index.d.ts",
                "  a /r/node_modules/a/a.d.ts marked",
                "  a/x /r/node_modules/a/x.d.ts marked",
                "  c /r/b/node_modules/c/c.d.ts marked",
                "  d /r/b/node_modules/d/lib/d.d.mts",
            ]
        );
        assert_eq!(found.of_configs, [0, 1, 1, 0]);
    }
}
