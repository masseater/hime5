use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, ModifierFlags, Node, SourceFile, Symbol, SymbolFlags};
use tsrs_core::P;

use super::{Reader, slots::annotation_of};

fn is_private(member: P<Node>) -> bool {
    member.modifier_flags().intersects(ModifierFlags::Private)
}

fn given_by(annotation: P<Node>) -> Vec<P<Node>> {
    if annotation.kind() == Kind::FunctionType {
        return annotation.type_node().into_iter().collect();
    }
    if annotation.kind() == Kind::TypeLiteral {
        return given_by_members(annotation.members());
    }
    vec![annotation]
}

fn given_by_members(members: &[P<Node>]) -> Vec<P<Node>> {
    members
        .iter()
        .filter(|&&member| !is_private(member))
        .flat_map(|&member| given_types_of(member))
        .collect()
}

fn given_types_of(declaration: P<Node>) -> Vec<P<Node>> {
    let given = match declaration.kind() {
        Kind::InterfaceDeclaration | Kind::ClassDeclaration => {
            return given_by_members(declaration.members());
        }
        Kind::FunctionDeclaration
        | Kind::MethodDeclaration
        | Kind::MethodSignature
        | Kind::GetAccessor
        | Kind::TypeAliasDeclaration => declaration.type_node(),
        _ => annotation_of(declaration),
    };
    given.map_or_else(Vec::new, given_by)
}

fn is_named_type(symbol: P<Symbol>) -> bool {
    symbol.declarations().iter().any(|declaration| {
        matches!(
            declaration.kind(),
            Kind::TypeAliasDeclaration | Kind::InterfaceDeclaration
        )
    })
}

impl Reader<'_> {
    fn exposed_by(&mut self, module: P<Symbol>) -> Vec<P<Symbol>> {
        let exports = self.exports_of(module);
        exports
            .into_iter()
            .map(|exported| self.resolved(exported))
            .collect()
    }

    fn given_symbols_of(&mut self, symbol: P<Symbol>) -> Vec<P<Symbol>> {
        let mut found = Vec::new();
        for given in symbol
            .declarations()
            .iter()
            .copied()
            .flat_map(given_types_of)
        {
            found.extend(self.referenced_symbols(given).iter());
        }
        found
    }

    pub fn readable_from(&mut self, entries: &[P<SourceFile>]) -> FxHashSet<P<Symbol>> {
        let mut found = FxHashSet::default();
        let mut exposed: Vec<P<Symbol>> = entries
            .iter()
            .filter_map(|entry| self.raw_symbol_at(entry.as_node()))
            .collect();
        while let Some(symbol) = exposed.pop() {
            if !found.insert(symbol) {
                continue;
            }
            if symbol.flags().intersects(SymbolFlags::Module) {
                exposed.extend(self.exposed_by(symbol));
            }
            for given in self.given_symbols_of(symbol) {
                if is_named_type(given) {
                    exposed.push(given);
                } else {
                    found.insert(given);
                }
            }
        }
        found
    }
}
