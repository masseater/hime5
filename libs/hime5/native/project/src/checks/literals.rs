use hime5_facts::{
    CopyProblem, FileFacts, Rule, Text, describe_concepts, is_name, is_subset, unique,
};
use tsrs_ast::{Kind, Node};
use tsrs_core::P;

use super::copies::copy_of;
use super::sites::{Site, enclosing_declaration_of};
use crate::concepts::{Holder, Holders, Lookup, Project, ProjectFile, owner_spans_in};
use crate::reader::{Reader, asserted_annotation_of};
use crate::syntax::{self, Spans, is_module_specifier, source_file_of, types_written_on};

const MAP: &str = "Map";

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

fn outermost_list_of(list: P<Node>) -> P<Node> {
    syntax::wrapping(list)
        .parent()
        .filter(|outer| outer.kind() == Kind::ArrayLiteralExpression)
        .map_or(list, outermost_list_of)
}

fn holder_of(literal: P<Node>) -> Option<P<Node>> {
    let value = syntax::wrapping(literal);
    let parent = value.parent()?;
    match parent.kind() {
        Kind::ArrayLiteralExpression => Some(outermost_list_of(parent)),
        Kind::PropertyAssignment if parent.initializer() == Some(value) => parent.parent(),
        _ => Some(value),
    }
}

fn map_of(entries: P<Node>) -> Option<P<Node>> {
    let argument = syntax::wrapping(entries);
    argument.parent().filter(|call| {
        call.kind() == Kind::NewExpression
            && call.arguments() == [argument]
            && call
                .expression()
                .is_some_and(|callee| callee.kind() == Kind::Identifier && callee.text() == MAP)
    })
}

fn is_listed_in_its_own_set(reader: &mut Reader<'_>, literal: P<Node>) -> bool {
    let asserted = asserted_annotation_of(literal);
    if asserted.is_some_and(|annotation| reader.names_a_declaration(annotation)) {
        return false;
    }
    let Some(holder) = holder_of(literal) else {
        return false;
    };
    let map = map_of(holder);
    let Some(constant) = enclosing_declaration_of(map.unwrap_or(holder)) else {
        return false;
    };
    let keyed = map.map_or(&[][..], |call| call.type_arguments());
    !types_written_on(constant)
        .iter()
        .chain(keyed)
        .any(|&written| reader.names_a_declaration(written))
}

fn list_written_by(
    project: &mut Project<'_>,
    literal: P<Node>,
    owners: &Holders,
) -> Option<P<Node>> {
    let holder = holder_of(literal).filter(|holder| {
        matches!(
            holder.kind(),
            Kind::ArrayLiteralExpression | Kind::ObjectLiteralExpression
        )
    })?;
    let constant = enclosing_declaration_of(holder)?;
    let t = project.reader.type_at(constant.name()?);
    let values = project
        .reader
        .held_values_of(constant)
        .or_else(|| project.reader.record_values_of(t))?;
    owners
        .iter()
        .any(|owner| is_subset(&values, &owner.values))
        .then_some(constant)
}

fn copy_at(project: &mut Project<'_>, lookup: &mut Lookup, node: P<Node>) -> Option<CopyProblem> {
    if is_listed_in_its_own_set(&mut project.reader, node) {
        return None;
    }
    let owners = lookup.literal_use_at(project, node)?.owners;
    let advice = advice_on(owners.first()?);
    let message = format!(
        "{} is a value of {}. {advice}",
        tsrs_scanner::get_text_of_node(node),
        describe_concepts(owners.iter().map(|owner| &owner.concept))
    );
    let problem = project.problem_at(node, Rule::OwnedLiteral, message);
    let constant = list_written_by(project, node, &owners);
    Some(copy_of(project, problem, constant))
}

pub fn owned_literal_copies(
    project: &mut Project<'_>,
    lookup: &mut Lookup,
    files: &[ProjectFile],
) -> Vec<CopyProblem> {
    files
        .iter()
        .filter(|file| !file.is_test)
        .flat_map(|file| &file.nodes.literals)
        .filter_map(|&node| copy_at(project, lookup, node))
        .collect()
}
