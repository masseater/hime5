use tsrs_ast::{Kind, Node};
use tsrs_core::P;

use super::Reader;
use crate::syntax;

fn queries_a_value(node: P<Node>) -> bool {
    match node.kind() {
        Kind::TypeQuery => true,
        Kind::ImportType if node.as_import_type_node().is_type_of() => true,
        Kind::UnionType
        | Kind::IntersectionType
        | Kind::TupleType
        | Kind::TypeLiteral
        | Kind::MappedType
        | Kind::FunctionType
        | Kind::ConstructorType => false,
        _ => node.for_each_child_static(&mut queries_a_value),
    }
}

fn passes_its_parameters(declaration: P<Node>, arguments: &[P<Node>]) -> bool {
    let parameters = declaration.type_parameters();
    parameters.len() == arguments.len()
        && parameters
            .iter()
            .zip(arguments)
            .all(|(parameter, argument)| {
                argument.kind() == Kind::TypeReference
                    && argument.type_arguments().is_empty()
                    && parameter.name().is_some_and(|name| {
                        let reference = argument.as_type_reference_node().type_name;
                        reference.kind() == Kind::Identifier && reference.text() == name.text()
                    })
            })
}

fn is_record_utility(declaration: P<Node>) -> bool {
    declaration.type_node().is_some_and(|node| {
        node.kind() == Kind::MappedType
            && node
                .as_mapped_type_node()
                .type_
                .is_some_and(|mapped| mapped.kind() == Kind::TypeReference)
    })
}

impl Reader<'_> {
    pub fn names_a_declaration(&mut self, type_node: P<Node>) -> bool {
        self.referenced_symbols(type_node).iter().any(|symbol| {
            symbol.declarations().iter().any(|&declaration| {
                !self.is_default_library(declaration) && !syntax::is_within(declaration, type_node)
            })
        })
    }

    fn references_a_contract(&mut self, node: P<Node>) -> bool {
        self.referenced_symbols(node).iter().any(|symbol| {
            symbol.declarations().iter().any(|&declaration| {
                syntax::declares_a_type(&[declaration]) && !self.is_default_library(declaration)
            })
        })
    }

    fn computes_contracted(&mut self, declaration: P<Node>) -> bool {
        if declaration
            .type_node()
            .is_some_and(|node| self.references_a_contract(node))
        {
            return true;
        }
        declaration.initializer().is_some_and(|initializer| {
            syntax::collection_types_of(initializer)
                .into_iter()
                .any(|node| self.references_a_contract(node))
        })
    }

    pub fn is_contracted(&mut self, declaration: P<Node>) -> bool {
        if let Some(&found) = self.contracted.get(&declaration) {
            return found;
        }
        let found = self.computes_contracted(declaration);
        self.contracted.insert(declaration, found);
        found
    }

    pub fn renamed_by(&mut self, declaration: P<Node>) -> Option<P<Node>> {
        if declaration.kind() != Kind::TypeAliasDeclaration {
            return None;
        }
        let mut body = declaration.type_node()?;
        while body.kind() == Kind::ParenthesizedType {
            body = body.type_node()?;
        }
        let original = match body.kind() {
            Kind::TypeReference => body.as_type_reference_node().type_name,
            Kind::ImportType if !body.as_import_type_node().is_type_of() => {
                body.as_import_type_node().qualifier?
            }
            _ => return None,
        };
        let names_a_type = self
            .symbol_at(original)
            .is_some_and(|symbol| syntax::declares_a_type(symbol.declarations()));
        (names_a_type && passes_its_parameters(declaration, body.type_arguments())).then_some(body)
    }

    fn is_derivation_utility(&mut self, type_node: P<Node>) -> bool {
        if type_node.kind() != Kind::TypeReference {
            return false;
        }
        self.symbol_at(type_node.as_type_reference_node().type_name)
            .is_some_and(|symbol| {
                symbol.declarations().iter().any(|&declaration| {
                    declaration.kind() == Kind::TypeAliasDeclaration
                        && syntax::is_generic(declaration)
                        && !is_record_utility(declaration)
                        && self.is_default_library(declaration)
                })
            })
    }

    fn inner_type_of(&mut self, type_node: P<Node>) -> Option<P<Node>> {
        match type_node.kind() {
            Kind::IndexedAccessType => Some(type_node.as_indexed_access_type_node().object_type),
            Kind::TypeOperator => {
                let operator = type_node.as_type_operator_node();
                (operator.operator == Kind::KeyOfKeyword).then_some(operator.type_)
            }
            Kind::TypeReference if self.is_derivation_utility(type_node) => {
                type_node.type_arguments().first().copied()
            }
            _ => None,
        }
    }

    fn is_plain_contract(&mut self, type_node: P<Node>) -> bool {
        type_node.kind() == Kind::TypeReference
            && type_node.type_arguments().is_empty()
            && self.references_a_contract(type_node)
    }

    fn is_derived_node(&mut self, type_node: P<Node>, allows_plain: bool) -> bool {
        if queries_a_value(type_node) {
            return true;
        }
        if type_node.kind() == Kind::ParenthesizedType {
            return type_node
                .type_node()
                .is_some_and(|node| self.is_derived_node(node, allows_plain));
        }
        if allows_plain && self.is_plain_contract(type_node) {
            return true;
        }
        self.inner_type_of(type_node)
            .is_some_and(|inner| self.is_derived_node(inner, true))
    }

    fn extends_a_contract(&mut self, interface: P<Node>) -> bool {
        interface
            .as_interface_declaration()
            .heritage_clauses
            .is_some_and(|clauses| {
                clauses.nodes().iter().any(|&clause| {
                    clause.as_heritage_clause().token == Kind::ExtendsKeyword
                        && self.references_a_contract(clause)
                })
            })
    }

    pub fn is_derived_type(&mut self, declaration: P<Node>) -> bool {
        if let Some(&found) = self.derived_types.get(&declaration) {
            return found;
        }
        let found = if declaration.kind() == Kind::InterfaceDeclaration {
            declaration.members().is_empty() && self.extends_a_contract(declaration)
        } else {
            declaration
                .type_node()
                .is_some_and(|node| self.is_derived_node(node, false))
        };
        self.derived_types.insert(declaration, found);
        found
    }
}
