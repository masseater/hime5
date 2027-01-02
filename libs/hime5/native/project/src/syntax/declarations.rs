use tsrs_ast::{Kind, ModifierFlags, Node, SourceFile};
use tsrs_core::P;

use super::jsdoc::blocks_of;
use super::{is_type_declaration, source_file_of, unwrapped};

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
