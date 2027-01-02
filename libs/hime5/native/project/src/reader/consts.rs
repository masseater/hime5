use hime5_facts::{Value, is_subset, same_values, unique};
use tsrs_ast::{Kind, Node, Symbol};
use tsrs_checker::{SignatureKind, Type};
use tsrs_core::P;

use super::Reader;
use super::values::{Values, literal_union_of, set_of};
use crate::syntax::{self, collected, source_file_of, spelled_values_in, unwrapped};

fn can_hold_value_set(declarations: &[P<Node>]) -> bool {
    !declarations.iter().any(|&declaration| {
        matches!(
            declaration.kind(),
            Kind::SourceFile | Kind::ModuleDeclaration | Kind::FunctionDeclaration
        ) || tsrs_ast::is_function_like(declaration)
    }) && declarations.iter().any(|&declaration| {
        syntax::is_type_declaration(declaration) || declaration.kind() == Kind::VariableDeclaration
    })
}

impl Reader<'_> {
    fn spelled_element_values_of(
        &mut self,
        element: P<Node>,
        found: &mut Vec<Value<'static>>,
    ) -> Option<()> {
        if element.kind() == Kind::SpreadElement {
            let values = self.named_values_of(element.expression()?)?;
            found.extend(values.iter().copied());
        } else {
            found.push(self.literal_at(element)?);
        }
        Some(())
    }

    fn element_values_of(&mut self, list: P<Node>) -> Option<Vec<Value<'static>>> {
        let mut found = Vec::new();
        for &element in list.elements() {
            self.spelled_element_values_of(element, &mut found)?;
        }
        Some(found)
    }

    pub fn list_values_of(&mut self, list: P<Node>) -> Option<Values> {
        let t = self.type_at(list);
        if let Some(values) = self.finite_values_of(t) {
            return Some(values);
        }
        self.element_values_of(list).and_then(set_of)
    }

    fn only_element_of(&mut self, collected: P<Node>) -> Option<Values> {
        if collected.kind() != Kind::ArrayLiteralExpression {
            return None;
        }
        self.element_values_of(collected)
            .filter(|values| !values.is_empty())
            .map(Into::into)
    }

    pub fn set_element_values_of(&mut self, t: P<Type>) -> Option<Values> {
        if t.is_union()
            || self.checker.is_array_like_type_exported(t)
            || self.property_of(t, "size").is_none()
            || self.property_of(t, "get").is_some()
        {
            return None;
        }
        let has = self.property_of(t, "has")?;
        let method = self.type_of(has);
        let &signature = self.signatures_of(method, SignatureKind::Call).first()?;
        literal_union_of(self.checker.get_type_at_position_exported(signature, 0))
    }

    pub fn container_values_of(&mut self, t: P<Type>) -> Option<Values> {
        self.finite_values_of(t)
            .or_else(|| self.set_element_values_of(t))
            .or_else(|| self.object_values_of(t))
    }

    pub fn record_values_of(&mut self, t: P<Type>) -> Option<Values> {
        self.checker
            .get_string_index_type(t)
            .and_then(literal_union_of)
    }

    fn named_values_of(&mut self, expression: P<Node>) -> Option<Values> {
        let t = self.type_at(expression);
        if let Some(values) = self.container_values_of(t) {
            return Some(values);
        }
        let symbol = self.symbol_at(expression)?;
        self.source_values_of(symbol)
    }

    fn object_values_and_keys_of(&mut self, t: P<Type>) -> Option<Values> {
        let values = self.object_values_of(t)?;
        let names = self.properties_of(t).iter().map(|&property| {
            Value::Text(match syntax::display_name(property) {
                std::borrow::Cow::Borrowed(name) => name,
                std::borrow::Cow::Owned(name) => tsrs_core::alloc_str(&name),
            })
        });
        Some(unique(values.iter().copied().chain(names)).into())
    }

    fn computed_source_values_of(&mut self, symbol: P<Symbol>) -> Option<Values> {
        let declarations = symbol.declarations();
        if !can_hold_value_set(declarations) {
            return None;
        }
        if declarations
            .iter()
            .any(|&declaration| syntax::is_type_declaration(declaration))
        {
            let t = self.declared_type(symbol);
            return self.finite_values_of(t);
        }
        let t = self.type_of(symbol);
        self.finite_values_of(t)
            .or_else(|| self.set_element_values_of(t))
            .or_else(|| self.object_values_and_keys_of(t))
            .or_else(|| {
                let declaration = symbol.value_declaration()?;
                (declaration.kind() == Kind::VariableDeclaration)
                    .then(|| self.declared_const_values_of(declaration))
                    .flatten()
            })
    }

    pub fn source_values_of(&mut self, symbol: P<Symbol>) -> Option<Values> {
        if let Some(found) = self.sources.get(&symbol) {
            return found.clone();
        }
        self.sources.insert(symbol, None);
        let found = self.computed_source_values_of(symbol);
        self.sources.insert(symbol, found.clone());
        found
    }

    pub fn has_source_values(&mut self, symbol: P<Symbol>) -> bool {
        self.source_values_of(symbol).is_some()
    }

    pub fn is_schema_call_with(&mut self, node: P<Node>, values: &[Value<'_>]) -> bool {
        let spelled = spelled_values_in(node);
        values.iter().any(|value| spelled.contains(value))
            || self
                .referenced_symbols(node)
                .iter()
                .any(|&symbol| self.has_source_values(symbol))
    }

    pub fn spelled_values_of(&mut self, declaration: P<Node>) -> Option<Values> {
        let t = self.type_at(declaration.name()?);
        self.container_values_of(t)
    }

    fn collected_values_of(&mut self, collected: P<Node>) -> Option<Values> {
        match collected.kind() {
            Kind::ArrayLiteralExpression => self.list_values_of(collected),
            Kind::ObjectLiteralExpression => {
                let t = self.type_at(collected);
                self.object_values_of(t)
            }
            _ => None,
        }
    }

    pub fn declared_const_values_of(&mut self, declaration: P<Node>) -> Option<Values> {
        if source_file_of(declaration).is_declaration_file() {
            return self.spelled_values_of(declaration);
        }
        let initializer = unwrapped(declaration.initializer()?);
        let t = self.type_at(declaration.name()?);
        match initializer.kind() {
            Kind::ObjectLiteralExpression => self.object_values_of(t),
            _ if let Some(values) = self.collected_values_of(collected(initializer)) => {
                Some(values)
            }
            Kind::CallExpression => self
                .schema_type_of(t)
                .and_then(literal_union_of)
                .filter(|values| self.is_schema_call_with(initializer, values)),
            _ => None,
        }
    }

    fn callee_declarations_of(&mut self, call: P<Node>) -> Vec<P<Node>> {
        if let Some(declaration) = self.signature_declaration(call) {
            return vec![declaration];
        }
        call.expression()
            .and_then(|callee| self.symbol_at(callee))
            .map_or_else(Vec::new, |symbol| symbol.declarations().to_vec())
    }

    fn calls_a_local_function(&mut self, root: P<Node>) -> bool {
        let mut calls = Vec::new();
        if syntax::is_call(root) {
            calls.push(root);
        }
        syntax::walk(root, &mut |node| {
            if syntax::is_call(node) {
                calls.push(node);
            }
        });
        calls.into_iter().any(|call| {
            let declarations = self.callee_declarations_of(call);
            declarations.is_empty()
                || declarations
                    .into_iter()
                    .any(|declaration| !self.is_outside(declaration))
        })
    }

    fn receiver_already_holds(&mut self, initializer: P<Node>, values: &[Value<'_>]) -> bool {
        if initializer.kind() != Kind::CallExpression {
            return false;
        }
        let Some(receiver) = initializer
            .expression()
            .filter(|callee| callee.kind() == Kind::PropertyAccessExpression)
            .and_then(|callee| callee.expression())
        else {
            return false;
        };
        let t = self.type_at(receiver);
        self.container_values_of(t)
            .is_some_and(|held| same_values(&held, values))
    }

    fn referenced_values_of(
        &mut self,
        initializer: P<Node>,
        declaration: P<Node>,
    ) -> Vec<Value<'static>> {
        let own = declaration.name().and_then(|name| self.symbol_at(name));
        let mut held = Vec::new();
        for &symbol in self.referenced_symbols(initializer).iter() {
            if Some(symbol) != own
                && let Some(values) = self.source_values_of(symbol)
            {
                held.extend(values.iter().copied());
            }
        }
        held
    }

    fn derives_initializer_values(
        &mut self,
        declaration: P<Node>,
        initializer: P<Node>,
        values: &[Value<'_>],
    ) -> bool {
        if self.calls_a_local_function(initializer) {
            return false;
        }
        let held = self.referenced_values_of(initializer, declaration);
        if held.is_empty() || !is_subset(values, &held) {
            return false;
        }
        if self.receiver_already_holds(initializer, values) {
            return true;
        }
        let spelled = spelled_values_in(initializer);
        !values.iter().any(|value| spelled.contains(value))
    }

    pub fn held_values_of(&mut self, declaration: P<Node>) -> Option<Values> {
        let initializer = declaration.initializer().map(unwrapped)?;
        let t = self.type_at(declaration.name()?);
        if literal_union_of(t).is_some() {
            return None;
        }
        if self.is_contracted(declaration) {
            return self
                .finite_values_of(t)
                .or_else(|| self.set_element_values_of(t));
        }
        self.container_values_of(t).or_else(|| {
            let collected = collected(initializer);
            self.collected_values_of(collected)
                .or_else(|| self.named_values_of(collected))
                .or_else(|| self.only_element_of(collected))
        })
    }

    fn computes_derived_value(&mut self, declaration: P<Node>) -> bool {
        if source_file_of(declaration).is_declaration_file() {
            return false;
        }
        let Some(initializer) = declaration.initializer().map(unwrapped) else {
            return false;
        };
        self.held_values_of(declaration).is_some_and(|values| {
            self.derives_initializer_values(declaration, initializer, &values)
        })
    }

    pub fn is_derived_value(&mut self, declaration: P<Node>) -> bool {
        if let Some(&found) = self.derived_values.get(&declaration) {
            return found;
        }
        let found = self.computes_derived_value(declaration);
        self.derived_values.insert(declaration, found);
        found
    }
}
