use std::rc::Rc;

use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, Node};
use tsrs_checker::Type;
use tsrs_core::P;

use crate::analysis::{Analysis, Spans};
use crate::consts::literal_value_at;
use crate::facts::{FileFacts, Problem, Text};
use crate::lookup::{Lookup, describe_holders, holder_of};
use crate::owners::Owner;
use crate::project::{Key, Project, ProjectFile, key_of};
use crate::slots::is_value_position;
use crate::syntax::{self, source_file_of};
use crate::value::{Value, is_subset};

const REQUIRE: &str = "require";

pub fn is_name(text: &str) -> bool {
    text.len() >= 2
        && text.bytes().all(|byte| {
            byte.is_ascii_alphanumeric()
                || matches!(byte, b'_' | b'@' | b'.' | b'#' | b'/' | b':' | b'$' | b'-')
        })
}

pub fn is_module_specifier(node: P<Node>) -> bool {
    node.parent().is_some_and(|parent| match parent.kind() {
        Kind::ImportDeclaration
        | Kind::ExportDeclaration
        | Kind::ExternalModuleReference
        | Kind::LiteralType => true,
        Kind::CallExpression => parent.expression().is_some_and(|callee| {
            callee.kind() == Kind::ImportKeyword
                || (callee.kind() == Kind::Identifier && callee.text() == REQUIRE)
        }),
        _ => false,
    })
}

fn is_module_constant(node: P<Node>) -> bool {
    let Some(declaration) = node.parent().filter(|parent| {
        parent.kind() == Kind::VariableDeclaration && parent.initializer() == Some(node)
    }) else {
        return false;
    };
    let mut enclosing = declaration.parent();
    while let Some(found) = enclosing {
        if tsrs_ast::is_function_like(found) {
            return false;
        }
        enclosing = found.parent();
    }
    true
}

fn is_definition(node: P<Node>) -> bool {
    let Some(parent) = node.parent() else {
        return false;
    };
    if parent.kind() != Kind::PropertyAssignment {
        return is_module_constant(node);
    }
    parent.initializer() == Some(node)
        && parent.parent().is_some_and(|object| {
            object.kind() == Kind::ObjectLiteralExpression && is_module_constant(object)
        })
}

fn are_nested(left: &[Value<'_>], right: &[Value<'_>]) -> bool {
    is_subset(left, right) || is_subset(right, left)
}

pub fn expected_owners_of(
    project: &mut Project<'_>,
    lookup: &mut Lookup,
    node: P<Node>,
    expected: Option<P<Type>>,
    value: Value<'static>,
) -> Vec<Rc<Owner>> {
    let Some(t) = expected else {
        return Vec::new();
    };
    let vocabulary = project.reader.vocabulary_of(t);
    let Some(vocabulary) = vocabulary.filter(|vocabulary| !vocabulary.admits_unnamed) else {
        return Vec::new();
    };
    let expected = project.reader.expected_symbols_of(node, t);
    let mut owners = lookup.owners_behind_all(project, &expected.symbols);
    owners.retain(|owner| {
        owner.values.contains(&value)
            && (!expected.is_nested || are_nested(&owner.values, &vocabulary.values))
    });
    owners
}

impl Project<'_> {
    fn imported_files_of(&mut self, file: &ProjectFile) -> Vec<Text> {
        let mut found = Vec::new();
        for &statement in file.source.statements().nodes() {
            let declaration = syntax::module_specifier_of(statement)
                .and_then(|specifier| self.reader.raw_symbol_at(specifier))
                .and_then(|symbol| symbol.declarations().first().copied());
            if let Some(declaration) = declaration {
                found.push(source_file_of(declaration));
            }
        }
        syntax::unique(found)
            .into_iter()
            .map(|file| self.path_of(file))
            .collect()
    }

    fn free_values_in(&mut self, file: &ProjectFile, excluded: &Spans) -> Vec<String> {
        let mut found = Vec::new();
        for &node in &file.nodes.literals {
            if matches!(
                node.kind(),
                Kind::StringLiteral | Kind::NoSubstitutionTemplateLiteral
            ) && is_name(node.text())
                && is_definition(node)
                && !is_module_specifier(node)
                && !excluded.contain(node, file.source)
                && !self.reader.has_finite_context(node)
            {
                found.push(node.text());
            }
        }
        syntax::unique(found)
            .into_iter()
            .map(str::to_owned)
            .collect()
    }
}

impl Analysis<'_, '_, '_> {
    pub fn free_literals(&mut self, owners: &[Rc<Owner>]) -> Vec<FileFacts> {
        let keys: FxHashSet<Key> = owners.iter().map(|owner| owner.key).collect();
        let files = Rc::clone(&self.project.files);
        let mut found = Vec::new();
        for file in files.iter() {
            let mut excluded = Spans::default();
            for &variable in &file.nodes.variables {
                if key_of(variable).is_some_and(|key| keys.contains(&key)) {
                    excluded.add(variable, file.source);
                }
            }
            for site in self.sites.iter().filter(|site| site.file == file.source) {
                excluded.add(site.node, file.source);
            }
            let values = self.project.free_values_in(file, &excluded);
            let imports = self.project.imported_files_of(file);
            if !values.is_empty() || !imports.is_empty() {
                found.push(FileFacts {
                    file: self.project.path_of(file.source),
                    values,
                    imports,
                });
            }
        }
        found
    }

    fn owned_literal_problem(&mut self, node: P<Node>) -> Option<Problem> {
        let value = literal_value_at(node)?;
        if !is_value_position(node) {
            return None;
        }
        let expected = self.project.reader.expected_type_of(node);
        let owners = expected_owners_of(self.project, &mut self.lookup, node, expected, value);
        if owners.is_empty() {
            return None;
        }
        let holders: Vec<_> = owners.iter().map(|owner| holder_of(owner)).collect();
        let message = format!(
            "{} is a value of {}. Write it through the owner's binding instead of as a literal.",
            tsrs_scanner::get_text_of_node(node),
            describe_holders(&holders)
        );
        Some(self.project.problem_at(node, "owned-literal", message))
    }

    pub fn owned_literal_problems(&mut self) -> Vec<Problem> {
        let files = Rc::clone(&self.project.files);
        files
            .iter()
            .filter(|file| !file.is_test)
            .flat_map(|file| &file.nodes.literals)
            .filter_map(|&node| self.owned_literal_problem(node))
            .collect()
    }
}
