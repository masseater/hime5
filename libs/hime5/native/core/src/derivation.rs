use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, Node, Symbol};
use tsrs_core::P;

use crate::project::{Key, key_of};
use crate::reader::Reader;
use crate::syntax::{self, source_file_of};

const DERIVATION_DEPTH: usize = 4;

fn contract_of(node: P<Node>) -> Option<P<Node>> {
    let parent = node.parent()?;
    match parent.kind() {
        Kind::SatisfiesExpression if parent.expression() == Some(node) => {
            Some(parent.as_satisfies_expression().type_)
        }
        Kind::VariableDeclaration if parent.initializer() == Some(node) => parent.type_node(),
        _ => None,
    }
}

fn is_function(node: P<Node>) -> bool {
    matches!(node.kind(), Kind::ArrowFunction | Kind::FunctionExpression)
}

fn derivation_of(declaration: P<Node>) -> Option<(Key, P<Node>)> {
    if source_file_of(declaration).is_declaration_file() {
        return None;
    }
    let body = match declaration.kind() {
        Kind::TypeAliasDeclaration => declaration.type_node()?,
        Kind::VariableDeclaration => declaration
            .initializer()
            .filter(|&body| !is_function(body))?,
        _ => return None,
    };
    key_of(declaration).map(|key| (key, body))
}

impl Reader<'_> {
    pub fn derived_declarations_of(&mut self, node: P<Node>) -> FxHashSet<P<Node>> {
        let mut found = FxHashSet::default();
        for scope in std::iter::once(node).chain(contract_of(node)) {
            for symbol in self.referenced_symbols(scope).iter() {
                found.extend(symbol.declarations());
            }
        }
        found
    }

    fn collect_source_keys(
        &mut self,
        node: P<Node>,
        ancestors: &mut Vec<P<Symbol>>,
        found: &mut Vec<Key>,
    ) {
        for &symbol in self.referenced_symbols(node).iter() {
            if ancestors.contains(&symbol) {
                continue;
            }
            for &declaration in symbol.declarations() {
                let Some((key, body)) = derivation_of(declaration) else {
                    continue;
                };
                found.push(key);
                if ancestors.len() < DERIVATION_DEPTH {
                    ancestors.push(symbol);
                    self.collect_source_keys(body, ancestors, found);
                    ancestors.pop();
                }
            }
        }
    }

    pub fn derivation_sources_of(&mut self, declaration: P<Node>) -> Vec<Key> {
        let Some((own, body)) = derivation_of(declaration) else {
            return Vec::new();
        };
        let mut found = Vec::new();
        self.collect_source_keys(body, &mut Vec::new(), &mut found);
        syntax::unique(found.into_iter().filter(|&key| key != own))
    }
}
