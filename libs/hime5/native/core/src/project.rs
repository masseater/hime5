use std::rc::Rc;
use std::sync::Arc;

use rustc_hash::{FxHashMap, FxHashSet};
use tsrs_ast::{Node, SourceFile};
use tsrs_core::P;

use crate::facts::{Problem, Text};
use crate::files::Disk;
use crate::nodes::Nodes;
use crate::packages::{Scope, scope_around};
use crate::paths;
use crate::reader::Reader;
use crate::syntax::{self, source_file_of};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Key {
    pub file: P<SourceFile>,
    pub name: &'static str,
    pub is_type: bool,
}

pub fn key_of(declaration: P<Node>) -> Option<Key> {
    let name = declaration.name()?;
    (name.kind() == tsrs_ast::Kind::Identifier).then(|| Key {
        file: source_file_of(declaration),
        name: name.text(),
        is_type: syntax::is_type_declaration(declaration),
    })
}

pub struct ProjectFile {
    pub source: P<SourceFile>,
    pub nodes: Nodes,
    pub is_test: bool,
}

pub struct Place {
    pub file: Text,
    pub line: usize,
    pub column: usize,
}

pub struct Project<'checker> {
    pub reader: Reader<'checker>,
    pub root: &'checker str,
    pub files: Rc<[ProjectFile]>,
    pub own: FxHashSet<P<SourceFile>>,
    paths: FxHashMap<P<SourceFile>, Text>,
    scopes: FxHashMap<String, Arc<Scope>>,
}

impl<'checker> Project<'checker> {
    pub fn new(reader: Reader<'checker>, root: &'checker str, files: Vec<ProjectFile>) -> Self {
        Project {
            reader,
            root,
            own: files.iter().map(|file| file.source).collect(),
            files: files.into(),
            paths: FxHashMap::default(),
            scopes: FxHashMap::default(),
        }
    }

    pub fn scope_of(&mut self, file: P<SourceFile>) -> Arc<Scope> {
        let name = file.file_name();
        let root = self.root;
        let scope = self.scopes.entry(paths::parent(name).to_owned());
        Arc::clone(scope.or_insert_with(|| Arc::new(scope_around(&Disk, name, root))))
    }

    pub fn package_names(&mut self) -> Vec<String> {
        let files = Rc::clone(&self.files);
        let names = files
            .iter()
            .filter_map(|file| self.scope_of(file.source).name.clone());
        let found: FxHashSet<String> = names.collect();
        found.into_iter().collect()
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

    pub fn problem_at(&mut self, node: P<Node>, rule: &'static str, message: String) -> Problem {
        let Place { file, line, column } = self.place_of(node);
        Problem {
            file,
            line,
            column,
            rule,
            message,
            fix: None,
        }
    }

    pub fn text_of(&mut self, key: Key) -> Text {
        let meaning = if key.is_type { "type" } else { "value" };
        format!("{}#{meaning}:{}", self.path_of(key.file), key.name).into()
    }
}
