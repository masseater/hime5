use std::cell::OnceCell;

use rustc_hash::{FxHashMap, FxHashSet};
use tsrs_ast::{Kind, SymbolFlags};

use crate::facts::Problem;
use crate::library::Libraries;
use crate::project::{Project, ProjectFile};
use crate::reader::Reader;
use crate::syntax;
use crate::value::{Value, describe_values};

pub const NAMES_RULE: &str = "hand-written-names";
const MINIMUM_NAMES: usize = 2;

pub struct OutsideNames<'project, 'load> {
    libraries: &'project Libraries<'load>,
    known: FxHashMap<&'static str, bool>,
    exported: OnceCell<FxHashSet<&'project str>>,
    values: OnceCell<FxHashSet<&'project str>>,
}

fn is_identifier(name: &str) -> bool {
    let is_start = |byte: u8| byte.is_ascii_alphabetic() || matches!(byte, b'_' | b'$');
    name.bytes().next().is_some_and(is_start)
        && name
            .bytes()
            .all(|byte| is_start(byte) || byte.is_ascii_digit())
}

const fn are_mostly_outside(outside: &[&str], names: &[&str]) -> bool {
    outside.len() >= MINIMUM_NAMES && outside.len() * 2 >= names.len()
}

impl Reader<'_> {
    fn is_global_type(&mut self, name: &str) -> bool {
        self.checker
            .resolve_name_exported(name, None, SymbolFlags::Type, false)
            .is_some_and(|symbol| {
                let declarations = symbol.declarations();
                syntax::declares_a_type(declarations)
                    && !syntax::carries_tag(declarations, name)
                    && declarations
                        .iter()
                        .all(|&declaration| self.is_outside(declaration))
            })
    }
}

impl<'project, 'load> OutsideNames<'project, 'load> {
    pub fn new(libraries: &'project Libraries<'load>) -> Self {
        Self {
            libraries,
            known: FxHashMap::default(),
            exported: OnceCell::new(),
            values: OnceCell::new(),
        }
    }

    fn is_type(&mut self, reader: &mut Reader<'_>, name: &'static str) -> bool {
        let libraries = self.libraries;
        let exported = &self.exported;
        *self.known.entry(name).or_insert_with(|| {
            is_identifier(name)
                && (exported
                    .get_or_init(|| libraries.outline().type_names().collect())
                    .contains(name)
                    || reader.is_global_type(name))
        })
    }

    fn is_value(&self, name: &str) -> bool {
        let libraries = self.libraries;
        let values = self.values.get_or_init(|| {
            let library = libraries.complete();
            let texts = library
                .entries()
                .iter()
                .flat_map(|entry| library.vocabularies_of(entry));
            texts
                .flat_map(|vocabulary| vocabulary.values.iter())
                .filter_map(|value| match value {
                    Value::Text(text) => Some(*text),
                    Value::Number(_) => None,
                })
                .chain(library.tag_names())
                .collect()
        });
        values.contains(name)
    }

    pub fn problems_in(&mut self, project: &mut Project<'_>, file: &ProjectFile) -> Vec<Problem> {
        let mut found = Vec::new();
        for &array in &file.nodes.arrays {
            let names: Vec<&'static str> = array
                .elements()
                .iter()
                .filter(|element| element.kind() == Kind::StringLiteral)
                .map(|element| element.text())
                .collect();
            if names.len() < MINIMUM_NAMES {
                continue;
            }
            let mut outside: Vec<&'static str> = names
                .iter()
                .copied()
                .filter(|&name| self.is_type(&mut project.reader, name))
                .collect();
            if !are_mostly_outside(&outside, &names) {
                continue;
            }
            let tags: FxHashSet<&str> = self.libraries.outline().tag_names().collect();
            outside.retain(|&name| !tags.contains(name));
            if !are_mostly_outside(&outside, &names) {
                continue;
            }
            outside.retain(|name| !self.is_value(name));
            if !are_mostly_outside(&outside, &names) {
                continue;
            }
            let message = format!(
                "The names {} are listed by hand, but {} are types that the language or a package declares. Let the code that reads this list decide by where each type is declared, so that a new type does not mean a new entry.",
                describe_values(names.iter().map(|&name| Value::Text(name))),
                describe_values(outside.iter().map(|&name| Value::Text(name)))
            );
            found.push(project.problem_at(array, NAMES_RULE, message));
        }
        found
    }
}
