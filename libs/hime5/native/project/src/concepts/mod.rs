mod flows;
mod lookup;
mod owners;
mod sites;

use std::cell::OnceCell;
use std::sync::Arc;

use hime5_facts::{Concept, Place, Problem, Rule, Scope, Text, paths};
use hime5_installed::scope_around;
use rustc_hash::{FxHashMap, FxHashSet};
use tsrs_ast::{Node, SourceFile, Symbol};
use tsrs_core::P;

pub use self::flows::{Flow, flows_in};
pub use self::lookup::{Holders, Lookup, owner_spans_in, tagged_type_holders_of};
pub use self::owners::{Scan, scan_owners};
pub use self::sites::{Site, sites_in};
use crate::reader::Reader;
use crate::syntax::{self, Key, Nodes, source_file_of};

pub struct ProjectFile {
    pub source: P<SourceFile>,
    pub nodes: Nodes,
    pub is_test: bool,
}

pub struct Project<'checker> {
    pub reader: Reader<'checker>,
    root: &'checker str,
    own: FxHashSet<P<SourceFile>>,
    paths: FxHashMap<P<SourceFile>, Text>,
    scopes: FxHashMap<String, Arc<Scope>>,
    entries: &'checker [P<SourceFile>],
    readable: OnceCell<FxHashSet<P<Symbol>>>,
}

impl<'checker> Project<'checker> {
    pub fn new(
        reader: Reader<'checker>,
        root: &'checker str,
        files: &[ProjectFile],
        entries: &'checker [P<SourceFile>],
    ) -> Self {
        Project {
            reader,
            root,
            own: files.iter().map(|file| file.source).collect(),
            paths: FxHashMap::default(),
            scopes: FxHashMap::default(),
            entries,
            readable: OnceCell::new(),
        }
    }

    pub fn is_own(&self, file: P<SourceFile>) -> bool {
        self.own.contains(&file)
    }

    pub fn is_readable(&mut self, constant: P<Symbol>) -> bool {
        let (reader, entries) = (&mut self.reader, self.entries);
        self.readable
            .get_or_init(|| reader.readable_from(entries))
            .contains(&constant)
    }

    pub fn scope_of(&mut self, file: P<SourceFile>) -> Arc<Scope> {
        let name = file.file_name();
        let root = self.root;
        let scope = self.scopes.entry(paths::parent(name).to_owned());
        Arc::clone(scope.or_insert_with(|| Arc::new(scope_around(name, root))))
    }

    pub fn package_names(&mut self, files: &[ProjectFile]) -> Vec<String> {
        let names = files
            .iter()
            .filter_map(|file| self.scope_of(file.source).name.clone());
        let found: FxHashSet<String> = names.collect();
        found.into_iter().collect()
    }

    pub fn proposed_id_of(&mut self, file: P<SourceFile>, name: &str) -> Option<String> {
        let scope = self.scope_of(file);
        let module = paths::relative(&scope.directory, file.file_name());
        let package = scope
            .name
            .as_deref()
            .unwrap_or_else(|| paths::base_name(self.root));
        syntax::concept_id_of(package, &module, name)
    }

    pub fn path_of(&mut self, file: P<SourceFile>) -> Text {
        let root = self.root;
        Arc::clone(
            self.paths
                .entry(file)
                .or_insert_with(|| paths::relative(root, file.file_name()).into()),
        )
    }

    pub fn place_of(&mut self, node: P<Node>) -> Place {
        let file = source_file_of(node);
        let (line, column) = syntax::position_of(node, file);
        Place {
            file: self.path_of(file),
            line,
            column,
        }
    }

    pub fn problem_at(&mut self, node: P<Node>, rule: Rule, message: String) -> Problem {
        Problem {
            place: self.place_of(node),
            rule,
            message,
        }
    }

    pub fn text_of(&mut self, key: Key) -> Text {
        let meaning = if key.is_type { "type" } else { "value" };
        format!("{}#{meaning}:{}", self.path_of(key.file), key.name).into()
    }

    pub fn concept_at(&mut self, node: P<Node>, key: Key, id: &str) -> Concept {
        Concept {
            key: self.text_of(key),
            id: id.into(),
            name: key.name.into(),
            place: self.place_of(node),
            package: self.scope_of(key.file).name.as_deref().map(Into::into),
            upstream: false,
            is_hidden: false,
        }
    }
}
