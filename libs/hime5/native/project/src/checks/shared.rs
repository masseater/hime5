use hime5_facts::{
    CopyProblem, Rule, Scope, SharedConstant, SharedConstants, Value, describe_values,
};
use tsrs_ast::{Kind, Node};
use tsrs_core::P;

use super::copies::copy_of;
use crate::concepts::{Project, ProjectFile};
use crate::reader::names_text;
use crate::syntax::{enclosing_constant_of, is_module_specifier, unwrapped};

fn is_expression(node: P<Node>) -> bool {
    !is_module_specifier(node)
        && node.parent().is_some_and(|parent| match parent.kind() {
            Kind::ExpressionStatement | Kind::TaggedTemplateExpression | Kind::ImportAttribute => {
                false
            }
            Kind::BindingElement | Kind::ImportSpecifier | Kind::ExportSpecifier => {
                parent.property_name_or_name() != Some(node)
            }
            _ => parent.name() != Some(node),
        })
}

fn constant_holding(project: &mut Project<'_>, node: P<Node>) -> Option<P<Node>> {
    enclosing_constant_of(node).filter(|&constant| {
        constant.initializer().map(unwrapped) == Some(node)
            && project.reader.constant_text_of(constant).is_some()
    })
}

fn is_checked_by_type(project: &mut Project<'_>, node: P<Node>) -> bool {
    project
        .reader
        .expected_type_of(node)
        .is_some_and(|expected| names_text(expected, node.text()))
}

fn constants_of<'shared>(
    shared: &'shared SharedConstants,
    text: &str,
    scope: &Scope,
) -> Vec<&'shared SharedConstant> {
    let named = shared.named(text);
    if named
        .iter()
        .any(|constant| scope.name.as_deref() == Some(&constant.package))
    {
        return Vec::new();
    }
    let (importable, rest): (Vec<_>, Vec<_>) = named
        .iter()
        .partition(|constant| scope.can_import(Some(&constant.package)));
    if importable.is_empty() {
        rest
    } else {
        importable
    }
}

fn message_of(text: &str, constants: &[&SharedConstant], scope: &Scope) -> String {
    let names: Vec<String> = constants
        .iter()
        .map(|SharedConstant { package, name }| format!("{name} of {package}"))
        .collect();
    let mut message = format!(
        "{} is {}. Import it instead of writing the text.",
        describe_values([Value::Text(text)]),
        names.join(" or ")
    );
    let package = &constants[0].package;
    if !scope.can_import(Some(package)) {
        message.push_str(" Add ");
        message.push_str(package);
        message.push_str(" to the package.json that is nearest to this file first.");
    }
    message
}

pub fn copies_in(
    project: &mut Project<'_>,
    file: &ProjectFile,
    shared: &SharedConstants,
) -> Vec<CopyProblem> {
    let scope = project.scope_of(file.source);
    let mut found = Vec::new();
    for &node in &file.nodes.literals {
        if !matches!(
            node.kind(),
            Kind::StringLiteral | Kind::NoSubstitutionTemplateLiteral
        ) {
            continue;
        }
        let constants = constants_of(shared, node.text(), &scope);
        if constants.is_empty() || !is_expression(node) {
            continue;
        }
        let holding = constant_holding(project, node);
        if holding.is_some() || !is_checked_by_type(project, node) {
            let message = message_of(node.text(), &constants, &scope);
            let problem = project.problem_at(node, Rule::SharedLiteral, message);
            found.push(copy_of(project, problem, holding));
        }
    }
    found
}
