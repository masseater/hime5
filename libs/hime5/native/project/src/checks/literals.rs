use hime5_facts::{FileFacts, Problem, Rule, Text, describe_concepts, is_name, unique};
use tsrs_ast::{Kind, Node};
use tsrs_core::P;

use super::sites::Site;
use crate::concepts::{Holder, Lookup, Project, ProjectFile, owner_spans_in};
use crate::reader::{Reader, is_value_position};
use crate::syntax::{
    self, Spans, is_module_specifier, literal_value_at, source_file_of, without_const_assertions,
};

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

fn imported_files_of(project: &mut Project<'_>, file: &ProjectFile) -> Vec<Text> {
    let mut found = Vec::new();
    for &statement in file.source.statements().nodes() {
        let declaration = syntax::module_specifier_of(statement)
            .and_then(|specifier| project.reader.raw_symbol_at(specifier))
            .and_then(|symbol| symbol.declarations().first().copied());
        if let Some(declaration) = declaration {
            found.push(source_file_of(declaration));
        }
    }
    unique(found)
        .into_iter()
        .map(|file| project.path_of(file))
        .collect()
}

fn free_values_in(reader: &mut Reader<'_>, file: &ProjectFile, excluded: &Spans) -> Vec<String> {
    let mut found = Vec::new();
    for &node in &file.nodes.literals {
        if matches!(
            node.kind(),
            Kind::StringLiteral | Kind::NoSubstitutionTemplateLiteral
        ) && is_name(node.text())
            && is_definition(node)
            && !is_module_specifier(node)
            && !excluded.contain(node, file.source)
            && !reader.has_finite_context(node)
        {
            found.push(node.text());
        }
    }
    unique(found).into_iter().map(str::to_owned).collect()
}

pub fn free_literals(
    project: &mut Project<'_>,
    lookup: &Lookup,
    files: &[ProjectFile],
    sites: &[Site],
) -> Vec<FileFacts> {
    let mut found = Vec::new();
    for file in files {
        let mut excluded = owner_spans_in(file, lookup);
        for site in sites.iter().filter(|site| site.file == file.source) {
            excluded.add(site.node, file.source);
        }
        let values = free_values_in(&mut project.reader, file, &excluded);
        let imports = imported_files_of(project, file);
        if !values.is_empty() || !imports.is_empty() {
            found.push(FileFacts {
                file: project.path_of(file.source),
                values,
                imports,
            });
        }
    }
    found
}

const fn advice_on(owner: &Holder) -> &'static str {
    if owner.is_hidden {
        "The package does not export it. Let the package export the owner, and write the value through it."
    } else if owner.is_widened {
        "The type of the owner does not hold its values. Write the owner `as const` without a wider annotation, and write the value through its binding."
    } else {
        "Write it through the owner's binding instead of as a literal."
    }
}

fn problem_of(project: &mut Project<'_>, lookup: &mut Lookup, node: P<Node>) -> Option<Problem> {
    let value = literal_value_at(node)?;
    let outer = without_const_assertions(node);
    if !is_value_position(outer) {
        return None;
    }
    let expected = project.reader.expected_type_of(outer);
    let owners = lookup.expected_owners_of(project, outer, expected, value);
    let advice = advice_on(owners.first()?);
    let message = format!(
        "{} is a value of {}. {advice}",
        tsrs_scanner::get_text_of_node(node),
        describe_concepts(owners.iter().map(|owner| &owner.concept))
    );
    Some(project.problem_at(node, Rule::OwnedLiteral, message))
}

pub fn owned_literal_problems(
    project: &mut Project<'_>,
    lookup: &mut Lookup,
    files: &[ProjectFile],
) -> Vec<Problem> {
    files
        .iter()
        .filter(|file| !file.is_test)
        .flat_map(|file| &file.nodes.literals)
        .filter_map(|&node| problem_of(project, lookup, node))
        .collect()
}
