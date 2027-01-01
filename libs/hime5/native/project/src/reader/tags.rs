use std::rc::Rc;

use hime5_facts::paths::is_test_path;
use tsrs_ast::{Kind, Node, SourceFile};
use tsrs_checker::{SignatureKind, Type};
use tsrs_core::P;

use super::{Reader, Values, names_text};
use crate::syntax::{self, Tag, is_module_const, is_module_type, source_file_of};

impl Reader<'_> {
    pub fn is_marked(&mut self, file: P<SourceFile>) -> bool {
        *self
            .marked
            .entry(file)
            .or_insert_with(|| syntax::is_marked(file))
    }

    pub fn tags_of(&mut self, node: P<Node>) -> Rc<[Tag]> {
        if let Some(found) = self.tags.get(&node) {
            return Rc::clone(found);
        }
        let file = source_file_of(node);
        let found: Rc<[Tag]> = if self.is_marked(file) {
            syntax::tags_of(node, file).into()
        } else {
            Rc::default()
        };
        self.tags.insert(node, Rc::clone(&found));
        found
    }

    fn is_callable(&mut self, t: P<Type>) -> bool {
        if !self.signatures_of(t, SignatureKind::Call).is_empty() {
            return true;
        }
        let never = self.checker.get_never_type();
        self.signatures_of(t, SignatureKind::Construct)
            .iter()
            .any(|&signature| {
                signature.parameters().is_empty()
                    || self.checker.get_type_at_position_exported(signature, 0) != never
            })
    }

    pub fn holds_value(&mut self, declaration: P<Node>) -> bool {
        if let Some(&found) = self.values_held.get(&declaration) {
            return found;
        }
        let found = declaration.name().is_some_and(|name| {
            let t = self.type_at(name);
            !self.is_callable(t)
        });
        self.values_held.insert(declaration, found);
        found
    }

    pub fn is_eligible(&mut self, node: P<Node>) -> bool {
        if is_module_const(node) {
            return self.holds_value(node)
                && !self.is_contracted(node)
                && !self.is_derived_value(node);
        }
        is_module_type(node) && !self.is_derived_type(node)
    }

    pub fn is_derived_target(&mut self, declaration: P<Node>) -> bool {
        if declaration.kind() == Kind::VariableDeclaration {
            return self.is_derived_value(declaration);
        }
        self.is_derived_type(declaration)
    }

    pub fn concept_id_of(&mut self, declaration: P<Node>) -> Option<String> {
        self.tags_of(declaration)
            .iter()
            .find(|tag| !tag.concept.is_empty())
            .map(|tag| tag.concept.clone())
    }

    pub fn owner_values_of(&mut self, declaration: P<Node>) -> Option<Values> {
        if is_test_path(source_file_of(declaration).file_name())
            || self.is_contracted(declaration)
            || self.is_derived_value(declaration)
        {
            return None;
        }
        self.declared_const_values_of(declaration)
    }

    fn has_no_value_sources(&mut self, scope: P<Node>, declaration: P<Node>) -> bool {
        let own = declaration.name().and_then(|name| self.symbol_at(name));
        !self
            .referenced_symbols(scope)
            .iter()
            .any(|&symbol| Some(symbol) != own && self.has_source_values(symbol))
    }

    pub fn raw_values_of(&mut self, declaration: P<Node>) -> Option<Values> {
        match declaration.kind() {
            Kind::VariableDeclaration => {
                if self.is_contracted(declaration) || self.is_derived_value(declaration) {
                    return None;
                }
                let initializer = declaration.initializer()?;
                if !self.has_no_value_sources(initializer, declaration) {
                    return None;
                }
                self.declared_const_values_of(declaration)
            }
            Kind::TypeAliasDeclaration => {
                let type_node = declaration.type_node()?;
                if self.is_derived_type(declaration)
                    || !syntax::is_set_type(syntax::held_type(type_node))
                    || !self.has_no_value_sources(type_node, declaration)
                {
                    return None;
                }
                let t = self.type_at(declaration.name()?);
                self.finite_values_of(t)
                    .or_else(|| self.set_element_values_of(t))
            }
            _ => None,
        }
    }

    fn is_checked_by_a_declaration(&mut self, constant: P<Node>, text: &str) -> bool {
        let satisfied = constant
            .initializer()
            .map_or_else(Vec::new, syntax::collection_types_of);
        syntax::types_written_on(constant)
            .into_iter()
            .any(|written| {
                let is_cast =
                    constant.type_node() != Some(written) && !satisfied.contains(&written);
                self.names_a_declaration(written)
                    && (!is_cast || names_text(self.type_from(written), text))
            })
    }

    pub fn constant_text_of(&mut self, declaration: P<Node>) -> Option<&'static str> {
        if declaration.kind() != Kind::VariableDeclaration {
            return None;
        }
        let initializer = syntax::unwrapped(declaration.initializer()?);
        if !matches!(
            initializer.kind(),
            Kind::StringLiteral | Kind::NoSubstitutionTemplateLiteral
        ) || self.is_checked_by_a_declaration(declaration, initializer.text())
        {
            return None;
        }
        Some(initializer.text()).filter(|text| text.chars().any(char::is_alphanumeric))
    }
}
