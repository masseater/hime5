use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, Node, SourceFile, Symbol};
use tsrs_core::P;

use super::{Reader, slots::annotation_of};

fn given_type_of(declaration: P<Node>) -> Option<P<Node>> {
    match declaration.kind() {
        Kind::FunctionDeclaration | Kind::TypeAliasDeclaration => declaration.type_node(),
        _ => annotation_of(declaration).and_then(|annotation| {
            if annotation.kind() == Kind::FunctionType {
                annotation.type_node()
            } else {
                Some(annotation)
            }
        }),
    }
}

impl Reader<'_> {
    fn exposed_by(&mut self, entry: P<SourceFile>) -> Vec<P<Symbol>> {
        let Some(module) = self.raw_symbol_at(entry.as_node()) else {
            return Vec::new();
        };
        let exports = self.exports_of(module);
        exports
            .into_iter()
            .map(|exported| self.resolved(exported))
            .collect()
    }

    pub fn readable_from(&mut self, entries: &[P<SourceFile>]) -> FxHashSet<P<Symbol>> {
        let mut found = FxHashSet::default();
        for &entry in entries {
            for symbol in self.exposed_by(entry) {
                found.insert(symbol);
                for given in symbol
                    .declarations()
                    .iter()
                    .copied()
                    .filter_map(given_type_of)
                {
                    found.extend(self.referenced_symbols(given).iter());
                }
            }
        }
        found
    }
}
