use std::cell::OnceCell;

use hime5_facts::{CopyProblem, Rule, Value, describe_values};
use rustc_hash::{FxHashMap, FxHashSet};
use tsrs_ast::Kind;

use super::copies::copy_of;
use super::sites::enclosing_declaration_of;
use crate::concepts::{Project, ProjectFile};
use crate::library::Libraries;
use crate::reader::Reader;

const MINIMUM_NAMES: usize = 2;

pub struct OutsideNames<'project, 'load> {
    libraries: &'project Libraries<'load>,
    known: FxHashMap<&'static str, bool>,
    exported: OnceCell<FxHashSet<&'project str>>,
    self_named: OnceCell<FxHashSet<&'project str>>,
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

impl<'project, 'load> OutsideNames<'project, 'load> {
    pub fn new(libraries: &'project Libraries<'load>) -> Self {
        Self {
            libraries,
            known: FxHashMap::default(),
            exported: OnceCell::new(),
            self_named: OnceCell::new(),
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
                .flat_map(|entry| library.named_values_of(entry));
            texts
                .flat_map(|vocabulary| vocabulary.values.iter())
                .filter_map(|value| match value {
                    Value::Text(text) => Some(*text),
                    Value::Number(_) => None,
                })
                .chain(library.self_named_types())
                .collect()
        });
        values.contains(name)
    }

    pub fn copies_in(&mut self, project: &mut Project<'_>, file: &ProjectFile) -> Vec<CopyProblem> {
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
            let libraries = self.libraries;
            let self_named = self
                .self_named
                .get_or_init(|| libraries.outline().self_named_types().collect());
            outside.retain(|&name| !self_named.contains(name));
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
            let problem = project.problem_at(array, Rule::HandWrittenNames, message);
            found.push(copy_of(project, problem, enclosing_declaration_of(array)));
        }
        found
    }
}
