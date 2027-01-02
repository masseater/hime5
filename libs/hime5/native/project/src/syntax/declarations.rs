use tsrs_ast::{Kind, ModifierFlags, Node, SourceFile};
use tsrs_core::P;

use super::jsdoc::blocks_of;
use super::{source_file_of, unwrapped};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Key {
    pub file: P<SourceFile>,
    pub name: &'static str,
    pub is_type: bool,
}

pub fn key_of(declaration: P<Node>) -> Option<Key> {
    let name = declaration.name()?;
    (name.kind() == Kind::Identifier).then(|| Key {
        file: source_file_of(declaration),
        name: name.text(),
        is_type: is_type_declaration(declaration),
    })
}

fn module_list_of(declaration: P<Node>) -> Option<P<Node>> {
    if declaration.kind() != Kind::VariableDeclaration
        || declaration
            .name()
            .is_none_or(|name| name.kind() != Kind::Identifier)
    {
        return None;
    }
    let list = declaration
        .parent()
        .filter(|list| list.kind() == Kind::VariableDeclarationList)?;
    let statement = list
        .parent()
        .filter(|parent| parent.kind() == Kind::VariableStatement)?;
    statement
        .parent()
        .filter(|parent| parent.kind() == Kind::SourceFile)?;
    tsrs_ast::is_var_const(list).then_some(statement)
}

pub fn declares_a_function(declaration: P<Node>) -> bool {
    let declared = if declaration.kind() == Kind::VariableDeclaration {
        declaration.initializer().map(unwrapped)
    } else {
        Some(declaration)
    };
    declared.is_some_and(tsrs_ast::is_function_like)
}

pub fn is_module_const(node: P<Node>) -> bool {
    module_list_of(node).is_some_and(|statement| {
        !statement
            .modifier_flags()
            .intersects(ModifierFlags::Ambient)
    })
}

pub fn is_declaration_const(node: P<Node>) -> bool {
    module_list_of(node).is_some() && source_file_of(node).is_declaration_file()
}

pub fn is_module_type(node: P<Node>) -> bool {
    matches!(
        node.kind(),
        Kind::InterfaceDeclaration | Kind::TypeAliasDeclaration
    ) && node
        .parent()
        .is_some_and(|parent| parent.kind() == Kind::SourceFile)
        && node.type_parameters().is_empty()
}

pub fn module_declarations_in(file: P<SourceFile>) -> Vec<P<Node>> {
    let mut found = Vec::new();
    for &statement in file.statements().nodes() {
        if statement.kind() == Kind::VariableStatement {
            let list = statement.as_variable_statement().declaration_list;
            let declarations = list.as_variable_declaration_list().declarations.nodes();
            found.extend(
                declarations
                    .iter()
                    .copied()
                    .filter(|&node| is_module_const(node)),
            );
        } else if is_module_type(statement) {
            found.push(statement);
        }
    }
    found
}

pub fn host_of(declaration: P<Node>) -> P<Node> {
    if declaration.kind() == Kind::VariableDeclaration {
        return declaration
            .parent()
            .and_then(|list| list.parent())
            .expect("a module constant has a statement");
    }
    declaration
}

pub fn has_split_blocks(declaration: P<Node>, file: P<SourceFile>) -> bool {
    blocks_of(host_of(declaration), file).nth(1).is_some()
}

pub fn enclosing_constant_of(node: P<Node>) -> Option<P<Node>> {
    tsrs_ast::find_ancestor(node, is_module_const)
}

pub fn is_type_declaration(node: P<Node>) -> bool {
    matches!(
        node.kind(),
        Kind::TypeAliasDeclaration | Kind::InterfaceDeclaration | Kind::EnumDeclaration
    )
}

pub fn declares_a_type(declarations: &[P<Node>]) -> bool {
    declarations
        .iter()
        .any(|&node| is_type_declaration(node) || node.kind() == Kind::ClassDeclaration)
}

fn members_of(declaration: P<Node>) -> &'static [P<Node>] {
    match declaration.kind() {
        Kind::InterfaceDeclaration | Kind::ClassDeclaration => declaration.members(),
        Kind::TypeAliasDeclaration => declaration
            .type_node()
            .filter(|node| node.kind() == Kind::TypeLiteral)
            .map_or(&[], |node| node.members()),
        _ => &[],
    }
}

fn spells_name(member: P<Node>, name: &str) -> bool {
    matches!(
        member.kind(),
        Kind::PropertySignature | Kind::PropertyDeclaration
    ) && member.type_node().is_some_and(|node| {
        node.kind() == Kind::LiteralType && {
            let literal = node.as_literal_type_node().literal;
            literal.kind() == Kind::StringLiteral && literal.text() == name
        }
    })
}

pub fn spells_its_name(declarations: &[P<Node>], name: &str) -> bool {
    declarations
        .iter()
        .flat_map(|&declaration| members_of(declaration))
        .any(|&member| spells_name(member, name))
}

pub fn is_generic(declaration: P<Node>) -> bool {
    matches!(
        declaration.kind(),
        Kind::TypeAliasDeclaration | Kind::InterfaceDeclaration
    ) && !declaration.type_parameters().is_empty()
}

pub fn enclosing_class_of(node: P<Node>) -> Option<P<Node>> {
    let mut enclosing = node.parent();
    while let Some(found) = enclosing {
        match found.kind() {
            Kind::ClassDeclaration => return Some(found),
            Kind::ClassExpression
            | Kind::FunctionDeclaration
            | Kind::FunctionExpression
            | Kind::ObjectLiteralExpression => return None,
            _ => enclosing = found.parent(),
        }
    }
    None
}

pub fn looped_list_of(variable: P<Node>) -> Option<P<Node>> {
    variable
        .parent()?
        .parent()
        .filter(|statement| statement.kind() == Kind::ForOfStatement)
        .map(|statement| statement.as_for_in_or_of_statement().expression)
}

fn lists_keys(type_node: P<Node>) -> bool {
    type_node.kind() == Kind::TypeOperator
        && type_node.as_type_operator_node().operator == Kind::KeyOfKeyword
        || type_node.for_each_child_static(&mut lists_keys)
}

pub fn is_key(parameter: P<Node>) -> bool {
    parameter.kind() == Kind::TypeParameter
        && parameter
            .as_type_parameter_declaration()
            .constraint
            .is_some_and(lists_keys)
}

pub fn declaring_type_of(member: P<Node>) -> Option<P<Node>> {
    let mut enclosing = member.parent();
    while let Some(found) = enclosing {
        if matches!(
            found.kind(),
            Kind::InterfaceDeclaration | Kind::ClassDeclaration
        ) {
            return Some(found);
        }
        enclosing = found.parent();
    }
    None
}
