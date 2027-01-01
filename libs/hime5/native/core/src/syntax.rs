use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, Node, SourceFile, Symbol};
use tsrs_core::P;

use crate::paths;

pub const NODE_MODULES: &str = "/node_modules/";

pub fn walk<F: FnMut(P<Node>)>(node: P<Node>, visit: &mut F) {
    node.for_each_child_static(&mut |child| {
        visit(child);
        walk(child, visit);
        false
    });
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

pub fn position_of(node: P<Node>, file: P<SourceFile>) -> (usize, usize) {
    let (line, character) = tsrs_scanner::get_ecma_line_and_utf16_character_of_position(
        file.get(),
        start_of(node, file),
    );
    (line + 1, usize::try_from(character).unwrap_or(0) + 1)
}

pub fn utf16_offset(file: P<SourceFile>, offset: u32) -> u32 {
    file.get_position_map().utf8_to_utf16(offset)
}

pub fn package_of(file_name: &str) -> &str {
    let after = file_name
        .rfind(NODE_MODULES)
        .map_or(file_name, |index| &file_name[index + NODE_MODULES.len()..]);
    let segments = if after.starts_with('@') { 2 } else { 1 };
    after
        .match_indices('/')
        .nth(segments - 1)
        .map_or(after, |(index, _)| &after[..index])
}

pub fn index_of(offset: u32) -> usize {
    usize::try_from(offset).unwrap_or(usize::MAX)
}

pub fn is_declaration_path(path: &str) -> bool {
    [".d.ts", ".d.mts", ".d.cts"]
        .iter()
        .any(|suffix| path.ends_with(suffix))
}

pub fn is_source_path(path: &str) -> bool {
    !is_declaration_path(path)
        && [".ts", ".tsx", ".mts", ".cts"]
            .iter()
            .any(|suffix| path.ends_with(suffix))
}

pub fn is_test_path(path: &str) -> bool {
    paths::base_name(path).contains(".test.") && is_source_path(path)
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

fn is_tag_named(member: P<Node>, name: &str) -> bool {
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

pub fn carries_tag(declarations: &[P<Node>], name: &str) -> bool {
    declarations
        .iter()
        .flat_map(|&declaration| members_of(declaration))
        .any(|&member| is_tag_named(member, name))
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
        .filter(|statement| {
            matches!(
                statement.kind(),
                Kind::ImportDeclaration | Kind::ExportDeclaration
            )
        })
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

pub fn is_wrapper(node: P<Node>) -> bool {
    matches!(
        node.kind(),
        Kind::AsExpression
            | Kind::ParenthesizedExpression
            | Kind::TypeAssertionExpression
            | Kind::SatisfiesExpression
    )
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

pub fn unique<Item: Copy + Eq + std::hash::Hash>(
    items: impl IntoIterator<Item = Item>,
) -> Vec<Item> {
    let mut found: Vec<Item> = Vec::new();
    let mut seen = FxHashSet::default();
    for item in items {
        if seen.insert(item) {
            found.push(item);
        }
    }
    found
}
