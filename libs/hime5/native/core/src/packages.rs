use rayon::prelude::*;
use rustc_hash::{FxHashMap, FxHashSet};

use crate::files::{Files, Kind};
use crate::jsdoc::OWNER_MARKER;
use crate::manifest::{Json, Manifest};
use crate::paths;
use crate::strings;
use crate::syntax::{NODE_MODULES, is_declaration_path};

const PACKAGE_JSON: &str = "package.json";
const NODE_MODULES_DIRECTORY: &str = "node_modules";
const TYPES_CONDITION: &str = "types";
const TYPES_SCOPE: &str = "@types/";
const DECLARATION_SUFFIXES: [&str; 9] = [
    ".d.ts", ".d.mts", ".d.cts", ".ts", ".tsx", ".mts", ".mtsx", ".cts", ".ctsx",
];
const SCRIPT_SUFFIXES: [(&str, &str); 3] =
    [(".js", ".d.ts"), (".mjs", ".d.mts"), (".cjs", ".d.cts")];
const FILES_AT_ONCE: usize = 24;

pub struct Dependency {
    pub specifier: String,
    pub declarations: String,
    pub is_marked: bool,
    pub mentions_owner: bool,
}

pub struct Package {
    pub directory: String,
    pub name: Option<String>,
    pub dependencies: Vec<Dependency>,
}

pub struct Packages {
    packages: Vec<Package>,
    of_configs: Vec<usize>,
}

struct Local {
    directory: String,
    name: Option<String>,
    installed: Vec<Installed>,
}

struct Installed {
    name: String,
    directory: String,
}

struct Declarations {
    specifier: String,
    path: String,
    mentions_owner: bool,
}

struct Visit {
    directory: String,
    names: Vec<String>,
}

#[derive(Default)]
struct Look {
    declarations: Vec<Vec<Declarations>>,
    declares: bool,
    required: Vec<String>,
}

#[derive(Default)]
struct Installation {
    visits: Vec<Visit>,
    looks: Vec<Look>,
    places: FxHashMap<String, usize>,
}

#[derive(Default)]
struct Targets<'json> {
    typed: Option<&'json str>,
    first: Option<&'json str>,
}

fn is_installed(directory: &str) -> bool {
    directory.contains(NODE_MODULES)
}

fn find_targets<'json>(value: &'json Json, is_typed: bool, found: &mut Targets<'json>) {
    match value {
        Json::Text(file) => {
            let file = file.strip_prefix("./").unwrap_or(file);
            found.first = found.first.or(Some(file));
            if is_typed {
                found.typed = found.typed.or(Some(file));
            }
        }
        Json::List(items) => {
            for item in items {
                find_targets(item, is_typed, found);
            }
        }
        Json::Map(entries) => {
            for (key, item) in entries {
                find_targets(item, key == TYPES_CONDITION, found);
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

fn declarations_candidate(path: &str) -> Option<String> {
    let path = path.replace('\\', "/");
    if DECLARATION_SUFFIXES
        .iter()
        .any(|suffix| path.ends_with(suffix))
    {
        return Some(path);
    }
    SCRIPT_SUFFIXES.iter().find_map(|(suffix, declaration)| {
        path.strip_suffix(suffix)
            .map(|stem| format!("{stem}{declaration}"))
    })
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

impl Installation {
    fn starting_from(locals: &[Local]) -> Self {
        let mut found = Self::default();
        for installed in locals.iter().flat_map(|local| &local.installed) {
            let at = found.place_of(&installed.directory);
            let names = &mut found.visits[at].names;
            if !names.contains(&installed.name) {
                names.push(installed.name.clone());
            }
        }
        found
    }

    fn place_of(&mut self, directory: &str) -> usize {
        if let Some(&at) = self.places.get(directory) {
            return at;
        }
        let at = self.visits.len();
        self.places.insert(directory.to_owned(), at);
        self.visits.push(Visit {
            directory: directory.to_owned(),
            names: Vec::new(),
        });
        at
    }

    fn look_around(&mut self, files: &impl Files) {
        while self.looks.len() < self.visits.len() {
            let looks: Vec<Look> = self.visits[self.looks.len()..]
                .par_iter()
                .with_max_len(1)
                .map(|visit| look_into(files, visit))
                .collect();
            for look in looks {
                for directory in &look.required {
                    self.place_of(directory);
                }
                self.looks.push(look);
            }
        }
    }

    fn marks(&self) -> Vec<bool> {
        let mut marks: Vec<bool> = self.looks.iter().map(|look| look.declares).collect();
        let mut is_settled = false;
        while !is_settled {
            is_settled = true;
            for (at, look) in self.looks.iter().enumerate().rev() {
                if !marks[at] && look.required.iter().any(|next| marks[self.places[next]]) {
                    marks[at] = true;
                    is_settled = false;
                }
            }
        }
        marks
    }

    fn dependencies_of(&self, local: &Local, marks: &[bool]) -> Vec<Dependency> {
        let mut seen = FxHashSet::default();
        let mut found = Vec::new();
        for installed in &local.installed {
            let at = self.places[&installed.directory];
            let names = self.visits[at].names.iter();
            for (_, declarations) in names
                .zip(&self.looks[at].declarations)
                .filter(|(name, _)| **name == installed.name)
            {
                for each in declarations {
                    if seen.insert(each.specifier.as_str()) {
                        found.push(Dependency {
                            specifier: each.specifier.clone(),
                            declarations: each.path.clone(),
                            is_marked: marks[at] || !is_installed(&installed.directory),
                            mentions_owner: each.mentions_owner,
                        });
                    }
                }
            }
        }
        found.sort_by(|left, right| strings::compare(&left.specifier, &right.specifier));
        found
    }
}

fn manifest_in(files: &impl Files, directory: &str) -> Option<Manifest> {
    let text = files.read(&format!("{directory}/{PACKAGE_JSON}"))?;
    serde_json::from_slice(&text).ok()
}

fn package_around(files: &impl Files, file: &str, root: &str) -> String {
    let mut found = paths::parent(file);
    while files.kind(&format!("{found}/{PACKAGE_JSON}")) != Some(Kind::File) {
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

fn local_in(files: &impl Files, directory: String) -> Local {
    let manifest = manifest_in(files, &directory).unwrap_or_default();
    let base = files.real_below("", &directory).unwrap_or_default();
    let installed = manifest
        .declared()
        .into_iter()
        .filter_map(|name| {
            Some(Installed {
                name: name.to_owned(),
                directory: files.real_below(&base, &format!("{NODE_MODULES_DIRECTORY}/{name}"))?,
            })
        })
        .collect();
    Local {
        name: manifest.name,
        directory,
        installed,
    }
}

fn first_declarations<'path>(
    files: &impl Files,
    directory: &str,
    paths: impl IntoIterator<Item = Option<&'path str>>,
) -> Option<String> {
    paths
        .into_iter()
        .flatten()
        .filter_map(declarations_candidate)
        .find_map(|path| files.real_below(directory, &path))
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
            let mut targets = Targets::default();
            find_targets(value, false, &mut targets);
            Some(Declarations {
                specifier: format!("{name}{}", &subpath[1..]),
                path: first_declarations(files, directory, [targets.typed, targets.first])?,
                mentions_owner: false,
            })
        })
        .collect();
    if found.iter().all(|each| each.specifier != name) {
        let entries = [&manifest.types, &manifest.typings, &manifest.main];
        let entry = first_declarations(files, directory, entries.map(Option::as_deref));
        found.extend(entry.map(|path| Declarations {
            specifier: name,
            path,
            mentions_owner: false,
        }));
    }
    found
}

fn add_declaration_files(files: &impl Files, directory: &str, found: &mut Vec<String>) {
    for entry in files.entries(directory) {
        let path = format!("{directory}/{}", entry.name);
        if entry.kind == Kind::Directory {
            if entry.name != NODE_MODULES_DIRECTORY {
                add_declaration_files(files, &path, found);
            }
        } else if is_declaration_path(&entry.name) {
            found.push(path);
        }
    }
}

fn mentions_marker(files: &impl Files, paths: &[String]) -> bool {
    let marker = memchr::memmem::Finder::new(OWNER_MARKER);
    let mut text = Vec::new();
    paths
        .iter()
        .any(|path| files.read_into(path, &mut text) && marker.find(&text).is_some())
}

fn declares_marker(files: &impl Files, directory: &str) -> bool {
    let mut found = Vec::new();
    add_declaration_files(files, directory, &mut found);
    found
        .par_chunks(FILES_AT_ONCE)
        .with_max_len(1)
        .any(|paths| mentions_marker(files, paths))
}

fn installed_directory_of(files: &impl Files, name: &str, from: &str) -> Option<String> {
    let mut directory = from;
    loop {
        let found = files.real_below(directory, &format!("{NODE_MODULES_DIRECTORY}/{name}"));
        if let Some(found) = found.filter(|path| files.kind(path) == Some(Kind::Directory)) {
            return Some(found);
        }
        directory = paths::above(directory)?;
    }
}

fn look_into(files: &impl Files, visit: &Visit) -> Look {
    let directory = &visit.directory;
    let manifest = manifest_in(files, directory).unwrap_or_default();
    let mut declarations: Vec<Vec<Declarations>> = visit
        .names
        .iter()
        .map(|name| declarations_of(files, name, directory, &manifest))
        .collect();
    let is_reached = visit.names.is_empty();
    if !is_reached && declarations.iter().all(Vec::is_empty) {
        return Look {
            declarations,
            ..Look::default()
        };
    }
    let is_installed = is_installed(directory);
    let declares = (is_reached || is_installed) && declares_marker(files, directory);
    let required = if (is_reached || is_installed) && !declares {
        manifest
            .runtime()
            .filter_map(|name| installed_directory_of(files, name, directory))
            .collect()
    } else {
        Vec::new()
    };
    if declares || !is_installed {
        for each in declarations.iter_mut().flatten() {
            each.mentions_owner = mentions_marker(files, std::slice::from_ref(&each.path));
        }
    }
    Look {
        declarations,
        declares,
        required,
    }
}

impl Packages {
    pub fn around(files: &impl Files, root: &str, configs: &[String]) -> Self {
        let mut directories: Vec<String> = Vec::new();
        let of_configs = configs
            .iter()
            .map(|config| {
                let directory = package_around(files, config, root);
                directories
                    .iter()
                    .position(|held| *held == directory)
                    .unwrap_or_else(|| {
                        directories.push(directory);
                        directories.len() - 1
                    })
            })
            .collect();
        let locals: Vec<Local> = directories
            .into_par_iter()
            .with_max_len(1)
            .map(|directory| local_in(files, directory))
            .collect();
        let mut found = Installation::starting_from(&locals);
        found.look_around(files);
        let marks = found.marks();
        let packages = locals
            .into_iter()
            .map(|local| Package {
                dependencies: found.dependencies_of(&local, &marks),
                directory: local.directory,
                name: local.name,
            })
            .collect();
        Self {
            packages,
            of_configs,
        }
    }

    pub fn of_config(&self, at: usize) -> &Package {
        &self.packages[self.of_configs[at]]
    }
}

#[cfg(test)]
mod tests {
    use super::Packages;
    use crate::files::memory::Memory;

    fn lines_of(packages: &Packages) -> Vec<String> {
        let mut lines = Vec::new();
        for package in &packages.packages {
            let name = package.name.as_deref().unwrap_or("-");
            lines.push(format!("{} {name}", package.directory));
            for each in &package.dependencies {
                let marked = if each.is_marked { " marked" } else { "" };
                let owner = if each.mentions_owner { " owner" } else { "" };
                lines.push(format!(
                    "  {} {}{marked}{owner}",
                    each.specifier, each.declarations
                ));
            }
        }
        lines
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
        let found = Packages::around(&files, "/r", &configs);
        assert_eq!(
            lines_of(&found),
            [
                "/r root",
                "  @s/n /r/node_modules/@types/s__n/index.d.ts",
                "  a /r/node_modules/a/a.d.ts marked",
                "  a/x /r/node_modules/a/x.d.ts marked owner",
                "/r/b -",
                "  c /r/b/node_modules/c/c.d.ts marked",
                "  d /r/b/node_modules/d/lib/d.d.mts",
            ]
        );
        assert_eq!(found.of_configs, [0, 1, 1, 0]);
    }
}
