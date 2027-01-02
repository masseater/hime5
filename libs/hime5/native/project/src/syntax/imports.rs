use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, Node, SourceFile, Symbol};
use tsrs_core::P;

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
