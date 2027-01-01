use hime5_facts::unique;
use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, Node, Symbol};
use tsrs_core::P;

use super::Reader;
use crate::syntax::{self, Key, key_of, source_file_of};

fn contracts_of(node: P<Node>) -> Vec<P<Node>> {
    let mut found = Vec::new();
    let mut inner = node;
    while let Some(outer) = inner.parent() {
        match outer.kind() {
            Kind::SatisfiesExpression => found.push(outer.as_satisfies_expression().type_),
            Kind::VariableDeclaration if outer.initializer() == Some(inner) => {
                found.extend(outer.type_node());
                break;
            }
            Kind::ParenthesizedExpression
            | Kind::AsExpression
            | Kind::CallExpression
            | Kind::NewExpression
            | Kind::PropertyAccessExpression
            | Kind::PropertyAssignment
            | Kind::ObjectLiteralExpression
            | Kind::ArrayLiteralExpression => {}
            _ => break,
        }
        inner = outer;
    }
    found
}

fn is_function(node: P<Node>) -> bool {
    matches!(node.kind(), Kind::ArrowFunction | Kind::FunctionExpression)
}

fn member_types_of(node: P<Node>) -> Vec<P<Node>> {
    node.members()
        .iter()
        .filter_map(|member| member.type_node())
        .flat_map(composed_types_in)
        .collect()
}

fn composed_types_in(type_node: P<Node>) -> Vec<P<Node>> {
    let held = syntax::held_type(type_node);
    match held.kind() {
        Kind::TypeLiteral => member_types_of(held),
        Kind::TypeReference
        | Kind::MappedType
        | Kind::ConditionalType
        | Kind::IntersectionType
        | Kind::UnionType
        | Kind::TupleType
        | Kind::IndexedAccessType => {
            vec![held]
        }
        _ => Vec::new(),
    }
}

fn composed_types_of(declaration: P<Node>) -> Vec<P<Node>> {
    match declaration.kind() {
        Kind::TypeAliasDeclaration => declaration
            .type_node()
            .map_or_else(Vec::new, composed_types_in),
        Kind::InterfaceDeclaration => {
            let clauses = declaration.as_interface_declaration().heritage_clauses;
            let inherited = clauses.map_or(&[][..], |clauses| clauses.nodes());
            inherited
                .iter()
                .copied()
                .chain(member_types_of(declaration))
                .collect()
        }
        _ => Vec::new(),
    }
}

fn derivation_of(declaration: P<Node>) -> Option<(Key, Vec<P<Node>>)> {
    if source_file_of(declaration).is_declaration_file() {
        return None;
    }
    let bodies = match declaration.kind() {
        Kind::TypeAliasDeclaration => vec![declaration.type_node()?],
        Kind::VariableDeclaration => {
            let value = declaration
                .initializer()
                .filter(|&body| !is_function(body))?;
            declaration.type_node().into_iter().chain([value]).collect()
        }
        _ => return None,
    };
    key_of(declaration).map(|key| (key, bodies))
}

impl Reader<'_> {
    pub fn derived_declarations_of(&mut self, node: P<Node>) -> FxHashSet<P<Node>> {
        let mut found = FxHashSet::default();
        for scope in std::iter::once(node).chain(contracts_of(node)) {
            self.collect_derived_declarations(scope, &mut found);
        }
        found
    }

    fn collect_derived_declarations(&mut self, scope: P<Node>, found: &mut FxHashSet<P<Node>>) {
        for symbol in self.referenced_symbols(scope).iter() {
            for &declaration in symbol.declarations() {
                if !found.insert(declaration) || !syntax::is_type_declaration(declaration) {
                    continue;
                }
                let scopes = if self.is_derived_type(declaration) {
                    vec![declaration]
                } else {
                    composed_types_of(declaration)
                };
                for scope in scopes {
                    self.collect_derived_declarations(scope, found);
                }
            }
        }
    }

    fn collect_source_keys(
        &mut self,
        node: P<Node>,
        seen: &mut FxHashSet<P<Symbol>>,
        found: &mut Vec<Key>,
    ) {
        for &symbol in self.referenced_symbols(node).iter() {
            if !seen.insert(symbol) {
                continue;
            }
            for &declaration in symbol.declarations() {
                let Some((key, bodies)) = derivation_of(declaration) else {
                    continue;
                };
                found.push(key);
                for body in bodies {
                    self.collect_source_keys(body, seen, found);
                }
            }
        }
    }

    fn source_keys_among(&mut self, nodes: &[P<Node>]) -> Vec<Key> {
        let mut seen = FxHashSet::default();
        let mut found = Vec::new();
        for &node in nodes {
            self.collect_source_keys(node, &mut seen, &mut found);
        }
        unique(found)
    }

    pub fn source_keys_of(&mut self, node: P<Node>) -> Vec<Key> {
        self.source_keys_among(&[node])
    }

    pub fn derivation_sources_of(&mut self, declaration: P<Node>) -> Vec<Key> {
        let Some((own, bodies)) = derivation_of(declaration) else {
            return Vec::new();
        };
        let mut found = self.source_keys_among(&bodies);
        found.retain(|&key| key != own);
        found
    }
}
