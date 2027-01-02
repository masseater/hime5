mod collections;
mod declarations;
mod ids;
mod jsdoc;
mod literals;
mod nodes;
mod spaces;

use hime5_facts::paths;
use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, Node, SourceFile, Symbol};
use tsrs_core::P;

pub use self::collections::{
    choices_of, collected, collecting, collection_types_of, held_type, holding_type, is_set_type,
    present_type, types_written_on, union_members_of,
};
pub use self::declarations::{
    Key, declares_a_function, enclosing_constant_of, has_split_blocks, host_of,
    is_declaration_const, is_module_const, is_module_type, key_of, module_declarations_in,
};
pub use self::ids::concept_id_of;
pub use self::jsdoc::{Tag, blocks_of, first_tags_in, is_marked, tags_of};
pub use self::literals::{Spans, is_module_specifier, literal_value_at, spelled_values_in};
pub use self::nodes::{Nodes, nodes_in};
pub use self::spaces::{is_space, trim, trim_end};

pub fn walk<F: FnMut(P<Node>)>(node: P<Node>, visit: &mut F) {
    node.for_each_child_static(&mut |child| {
        visit(child);
        walk(child, visit);
        false
    });
}

pub fn walk_from<F: FnMut(P<Node>)>(root: P<Node>, visit: &mut F) {
    visit(root);
    walk(root, visit);
}

pub fn is_within(node: P<Node>, outer: P<Node>) -> bool {
    source_file_of(node) == source_file_of(outer)
        && node.pos() >= outer.pos()
        && node.end() <= outer.end()
}

pub fn source_file_of(node: P<Node>) -> P<SourceFile> {
    tsrs_ast::get_source_file_of_node(node).expect("every node of a program has a file")
}

pub fn start_of(node: P<Node>, file: P<SourceFile>) -> u32 {
    tsrs_scanner::get_token_pos_of_node(node, file, false)
}

pub fn end_of(node: P<Node>) -> u32 {
    node.end().expect_source("a parsed node has an end")
}

pub fn position_at(file: P<SourceFile>, offset: u32) -> (usize, usize) {
    let (line, character) =
        tsrs_scanner::get_ecma_line_and_utf16_character_of_position(file.get(), offset);
    (line + 1, usize::try_from(character).unwrap_or(0) + 1)
}

pub fn package_of(file: P<SourceFile>) -> &'static str {
    paths::package_of(file.get().file_name())
}

pub fn position_of(node: P<Node>, file: P<SourceFile>) -> (usize, usize) {
    position_at(file, start_of(node, file))
}

pub fn utf16_offset(file: P<SourceFile>, offset: u32) -> u32 {
    file.get_position_map().utf8_to_utf16(offset)
}

pub fn index_of(offset: u32) -> usize {
    usize::try_from(offset).unwrap_or(usize::MAX)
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

fn names_an_entity(expression: P<Node>) -> bool {
    match expression.kind() {
        Kind::Identifier => true,
        Kind::PropertyAccessExpression => expression.expression().is_some_and(names_an_entity),
        _ => false,
    }
}

fn is_alias_declaration(declaration: P<Node>) -> bool {
    match declaration.kind() {
        Kind::ImportSpecifier
        | Kind::ImportClause
        | Kind::NamespaceImport
        | Kind::NamespaceExport
        | Kind::ExportSpecifier
        | Kind::ImportEqualsDeclaration => true,
        Kind::ExportAssignment => declaration.expression().is_some_and(names_an_entity),
        _ => false,
    }
}

pub fn is_alias_symbol(symbol: P<Symbol>) -> bool {
    symbol
        .declarations()
        .iter()
        .any(|&declaration| is_alias_declaration(declaration))
}

pub fn module_specifier_of(statement: P<Node>) -> Option<P<Node>> {
    matches!(
        statement.kind(),
        Kind::ImportDeclaration | Kind::ExportDeclaration
    )
    .then(|| statement.module_specifier())
    .flatten()
    .filter(|specifier| specifier.kind() == Kind::StringLiteral)
}

pub fn imports_of(file: P<SourceFile>) -> FxHashSet<&'static str> {
    file.statements()
        .nodes()
        .iter()
        .filter_map(|&statement| module_specifier_of(statement))
        .map(|specifier| specifier.text())
        .collect()
}

pub fn display_name(symbol: P<Symbol>) -> std::borrow::Cow<'static, str> {
    let name = tsrs_ast::symbol_name(symbol);
    if name.starts_with(tsrs_ast::INTERNAL_SYMBOL_NAME_PREFIX) {
        return std::borrow::Cow::Owned(tsrs_ast::escape_internal_symbol_name(name));
    }
    std::borrow::Cow::Borrowed(name)
}

pub fn stated_name_of(name: P<Node>) -> Option<std::borrow::Cow<'static, str>> {
    tsrs_ast::try_get_text_of_property_name(name).map(Into::into)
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

pub fn without_const_assertions(mut node: P<Node>) -> P<Node> {
    while let Some(parent) = node.parent().filter(|&parent| {
        parent.kind() == Kind::ParenthesizedExpression || tsrs_ast::is_const_assertion(parent)
    }) {
        node = parent;
    }
    node
}

pub fn is_wrapper(node: P<Node>) -> bool {
    matches!(
        node.kind(),
        Kind::AsExpression
            | Kind::ParenthesizedExpression
            | Kind::TypeAssertionExpression
            | Kind::SatisfiesExpression
    )
}

pub fn asserted_type_of(expression: P<Node>) -> Option<P<Node>> {
    match expression.kind() {
        _ if tsrs_ast::is_const_assertion(expression) => None,
        Kind::AsExpression => Some(expression.as_as_expression().type_),
        Kind::TypeAssertionExpression => Some(expression.as_type_assertion().type_),
        Kind::SatisfiesExpression => Some(expression.as_satisfies_expression().type_),
        _ => None,
    }
}

pub fn unwrapped(mut expression: P<Node>) -> P<Node> {
    while is_wrapper(expression) {
        expression = expression
            .expression()
            .expect("a wrapper holds an expression");
    }
    expression
}

pub fn wrapping(mut node: P<Node>) -> P<Node> {
    while let Some(parent) = node.parent().filter(|&parent| is_wrapper(parent)) {
        node = parent;
    }
    node
}

pub fn is_call(node: P<Node>) -> bool {
    matches!(node.kind(), Kind::CallExpression | Kind::NewExpression)
}
