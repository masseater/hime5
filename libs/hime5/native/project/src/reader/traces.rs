use hime5_facts::{Value, same_values, unique};
use tsrs_ast::{Kind, Node, Symbol, SymbolFlags};
use tsrs_checker::Type;
use tsrs_core::P;

use super::slots::{
    alias_declaration_of, annotation_of, asserted_annotation_of, assigned_target_of,
    comparison_peer_of, container_of, returning_function_of, without_choices,
};
use super::{Reader, literal_union_of, literals_of};
use crate::syntax;

type Place = [Value<'static>];

fn alternatives_to(mut expression: P<Node>) -> Vec<P<Node>> {
    let outer = without_choices(expression);
    let mut found = Vec::new();
    while expression != outer
        && let Some(parent) = expression.parent()
    {
        let choices = syntax::choices_of(parent).into_iter();
        found.extend(choices.filter(|&choice| choice != expression));
        expression = parent;
    }
    found
}

fn sources_of(call: P<Node>) -> Vec<P<Node>> {
    let callee = call.expression().and_then(|callee| match callee.kind() {
        Kind::PropertyAccessExpression => callee.expression(),
        Kind::Identifier => Some(callee),
        _ => None,
    });
    let arguments = call.arguments().iter().copied();
    callee.into_iter().chain(arguments).collect()
}

fn looped_list_of(variable: P<Node>) -> Option<P<Node>> {
    variable
        .parent()?
        .parent()
        .filter(|statement| statement.kind() == Kind::ForOfStatement)
        .map(|statement| statement.as_for_in_or_of_statement().expression)
}

fn calling(argument: P<Node>) -> Option<P<Node>> {
    argument
        .parent()
        .filter(|&call| syntax::is_call(call) && call.arguments().contains(&argument))
}

fn is_function_type(type_node: P<Node>) -> bool {
    matches!(type_node.kind(), Kind::FunctionType | Kind::ConstructorType)
}

fn is_predicate(parameter: P<Node>) -> bool {
    parameter
        .type_node()
        .filter(|&annotation| is_function_type(annotation))
        .and_then(|annotation| annotation.type_node())
        .is_some_and(|returned| returned.kind() == Kind::TypePredicate)
}

#[derive(Default)]
pub struct Traced {
    pub named: Vec<P<Symbol>>,
    pub lists: Vec<P<Symbol>>,
}

#[derive(Default)]
struct Trace {
    passed: Vec<P<Node>>,
    found: Traced,
}

impl Trace {
    fn enters(&mut self, node: P<Node>) -> bool {
        let is_new = !self.passed.contains(&node);
        if is_new {
            self.passed.push(node);
        }
        is_new
    }
}

impl Reader<'_> {
    fn values_taken_by(&mut self, t: P<Type>) -> Vec<Value<'static>> {
        literals_of(self.bound_of(t).unwrap_or(t))
    }

    fn values_named_by(&mut self, type_node: P<Node>) -> Vec<Value<'static>> {
        let t = self.type_from(type_node);
        if type_node.kind() == Kind::TypeQuery {
            return self
                .finite_values_of(t)
                .map_or_else(Vec::new, |values| values.to_vec());
        }
        self.values_taken_by(t)
    }

    fn aliased_type_of(&mut self, type_node: P<Node>) -> Option<P<Node>> {
        if type_node.kind() != Kind::TypeReference {
            return None;
        }
        self.symbol_at(type_node.as_type_reference_node().type_name)
            .and_then(alias_declaration_of)?
            .type_node()
    }

    fn trace_type(&mut self, type_node: P<Node>, place: &Place, trace: &mut Trace) -> bool {
        if is_function_type(type_node) {
            return type_node
                .type_node()
                .is_some_and(|returned| self.trace_type(returned, place, trace));
        }
        if tsrs_ast::is_type_node(type_node) {
            if same_values(&self.values_named_by(type_node), place) {
                let named = self.referenced_symbols(type_node);
                trace.found.named.extend(named.iter());
                return true;
            }
            if let Some(aliased) = self.aliased_type_of(type_node)
                && trace.enters(aliased)
                && self.trace_type(aliased, place, trace)
            {
                return true;
            }
        }
        let mut parts = Vec::new();
        type_node.for_each_child_static(&mut |part| {
            parts.push(part);
            false
        });
        let mut is_found = false;
        for part in parts {
            is_found |= self.trace_type(part, place, trace);
        }
        is_found
    }

    fn trace_annotation(&mut self, annotation: P<Node>, place: &Place, trace: &mut Trace) -> bool {
        let annotation = self.bounding(annotation);
        !self.trace_type(annotation, place, trace)
            && self
                .referenced_symbols(annotation)
                .iter()
                .any(|symbol| symbol.flags().intersects(SymbolFlags::TypeParameter))
    }

    fn trace_call(
        &mut self,
        call: P<Node>,
        given: Option<P<Node>>,
        place: &Place,
        trace: &mut Trace,
    ) {
        for &written in call.type_arguments() {
            self.trace_annotation(written, place, trace);
        }
        for source in sources_of(call) {
            if Some(source) != given {
                self.trace_expression(source, Some(place), trace);
            }
        }
    }

    fn trace_narrowing(&mut self, call: P<Node>, trace: &mut Trace) {
        for source in sources_of(call) {
            let t = self.type_at(source);
            if let Some(held) = self.finite_values_of(t) {
                self.trace_expression(source, Some(&held), trace);
            }
        }
    }

    fn trace_returned(&mut self, call: P<Node>, place: &Place, trace: &mut Trace) {
        let Some(declaration) = self
            .signature_declaration(call)
            .filter(|&declaration| tsrs_ast::is_function_like(declaration))
        else {
            return;
        };
        let is_open = declaration
            .type_node()
            .is_some_and(|returned| self.trace_annotation(returned, place, trace));
        if !is_open {
            return;
        }
        if declaration.parameters().iter().copied().any(is_predicate) {
            self.trace_narrowing(call, trace);
        }
        self.trace_call(call, None, place, trace);
    }

    fn function_type_in(&mut self, type_node: P<Node>, trace: &mut Trace) -> Option<P<Node>> {
        match type_node.kind() {
            Kind::FunctionType => Some(type_node),
            Kind::ParenthesizedType => self.function_type_in(type_node.type_node()?, trace),
            Kind::UnionType => syntax::union_members_of(type_node)
                .iter()
                .find_map(|&member| self.function_type_in(member, trace)),
            _ => {
                let aliased = self.aliased_type_of(type_node)?;
                trace
                    .enters(aliased)
                    .then(|| self.function_type_in(aliased, trace))
                    .flatten()
            }
        }
    }

    fn trace_parameter(&mut self, parameter: P<Node>, place: &Place, trace: &mut Trace) {
        let Some(callback) = parameter.parent() else {
            return;
        };
        let outer = without_choices(callback);
        let index = callback
            .parameters()
            .iter()
            .position(|&declared| declared == parameter);
        let declared = self
            .slot_of(outer)
            .and_then(|slot| {
                if tsrs_ast::is_function_like(slot) {
                    return Some(slot);
                }
                let annotation = annotation_of(slot)?;
                self.function_type_in(annotation, trace)
            })
            .zip(index)
            .and_then(|(function, index)| function.parameters().get(index)?.type_node());
        let is_open = declared.is_none_or(|declared| self.trace_annotation(declared, place, trace));
        if is_open && let Some(call) = calling(outer) {
            self.trace_call(call, Some(outer), place, trace);
        }
    }

    fn trace_held(&mut self, element: P<Node>, place: &Place, trace: &mut Trace) {
        if let Some(held) = element.parent().and_then(|pattern| pattern.parent()) {
            self.trace_declaration(held, place, trace);
        }
    }

    fn trace_declaration(&mut self, named: P<Node>, place: &Place, trace: &mut Trace) -> bool {
        let declaration = self.destructured_property_of(named).unwrap_or(named);
        if let Some(annotation) = annotation_of(declaration) {
            let is_open = self.trace_annotation(annotation, place, trace);
            if is_open && named.kind() == Kind::BindingElement {
                self.trace_held(named, place, trace);
            }
            return is_open;
        }
        match declaration.kind() {
            Kind::PropertyAssignment | Kind::VariableDeclaration => {
                let source = declaration.initializer().or_else(|| looped_list_of(named));
                if let Some(source) = source {
                    self.trace_expression(source, Some(place), trace);
                }
            }
            Kind::BindingElement => self.trace_held(declaration, place, trace),
            Kind::Parameter => self.trace_parameter(declaration, place, trace),
            _ => {}
        }
        false
    }

    fn declared_values_at(&mut self, expression: P<Node>) -> Vec<Value<'static>> {
        let declared = match expression.kind() {
            Kind::Identifier | Kind::PropertyAccessExpression => self.symbol_at(expression),
            _ => None,
        };
        let t = match declared {
            Some(symbol) => self.type_of(symbol),
            None => self.type_at(expression),
        };
        self.values_taken_by(t)
    }

    fn trace_expression(&mut self, expression: P<Node>, place: Option<&Place>, trace: &mut Trace) {
        if !trace.enters(expression) {
            return;
        }
        for choice in syntax::choices_of(expression) {
            self.trace_expression(choice, place, trace);
        }
        let own = place.map_or_else(|| self.declared_values_at(expression), <[_]>::to_vec);
        if own.is_empty() {
            return;
        }
        if let Some(asserted) = syntax::asserted_type_of(expression) {
            self.trace_annotation(asserted, &own, trace);
            if expression.kind() != Kind::SatisfiesExpression {
                return;
            }
        }
        match expression.kind() {
            Kind::AwaitExpression | Kind::YieldExpression => {
                self.trace_source(expression, Some(&own), trace);
            }
            Kind::NonNullExpression
            | Kind::ParenthesizedExpression
            | Kind::SatisfiesExpression
            | Kind::AsExpression
            | Kind::TypeAssertionExpression => self.trace_source(expression, place, trace),
            Kind::NewExpression => self.trace_call(expression, None, &own, trace),
            Kind::CallExpression if self.is_schema_of(expression, &own) => {
                let named = self.referenced_symbols(expression);
                trace.found.named.extend(named.iter());
            }
            Kind::CallExpression => self.trace_returned(expression, &own, trace),
            Kind::ArrowFunction | Kind::FunctionExpression => {
                self.trace_body(expression, &own, trace);
            }
            Kind::ElementAccessExpression if self.symbol_at(expression).is_none() => {
                self.trace_source(expression, Some(&own), trace);
            }
            _ if place.is_none()
                && let Some(source) = self.copied_value_of(expression) =>
            {
                self.trace_expression(source, None, trace);
            }
            _ => self.trace_name(expression, &own, trace),
        }
    }

    fn trace_source(&mut self, expression: P<Node>, place: Option<&Place>, trace: &mut Trace) {
        if let Some(source) = expression.expression() {
            self.trace_expression(source, place, trace);
        }
    }

    fn checks(&mut self, t: P<Type>, place: &Place) -> bool {
        self.schema_type_of(t)
            .and_then(literal_union_of)
            .is_some_and(|values| same_values(&values, place))
    }

    fn is_schema_of(&mut self, expression: P<Node>, place: &Place) -> bool {
        let t = self.type_at(expression);
        self.checks(t, place)
    }

    fn trace_body(&mut self, function: P<Node>, place: &Place, trace: &mut Trace) {
        if let Some(returned) = function.type_node() {
            self.trace_annotation(returned, place, trace);
        } else if let Some(body) = function.body().filter(|body| body.kind() != Kind::Block) {
            self.trace_expression(body, Some(place), trace);
        }
    }

    fn copied_value_of(&mut self, name: P<Node>) -> Option<P<Node>> {
        let declaration = self.symbol_at(name)?.value_declaration()?;
        let is_copy = declaration.kind() == Kind::VariableDeclaration
            && declaration.type_node().is_none()
            && declaration.name()?.kind() == Kind::Identifier;
        is_copy.then(|| declaration.initializer()).flatten()
    }

    fn is_computed_by_function(&mut self, declaration: P<Node>) -> bool {
        let Some(initializer) = declaration.initializer() else {
            return false;
        };
        let mut is_computed = false;
        syntax::walk_from(initializer, &mut |node| {
            is_computed |= tsrs_ast::is_function_like(node);
        });
        is_computed
            || self.referenced_symbols(initializer).iter().any(|symbol| {
                symbol.declarations().iter().any(|&declaration| {
                    !self.is_outside(declaration) && syntax::declares_a_function(declaration)
                })
            })
    }

    fn trace_list(&mut self, symbol: P<Symbol>, place: &Place, trace: &mut Trace) {
        let Some(declaration) = symbol
            .value_declaration()
            .filter(|declaration| declaration.kind() == Kind::VariableDeclaration)
        else {
            return;
        };
        let t = self.type_of(symbol);
        if self.checks(t, place) {
            trace.found.named.push(symbol);
            return;
        }
        let held = self
            .finite_values_of(t)
            .or_else(|| self.object_values_of(t));
        if !held.is_some_and(|values| same_values(&values, place)) {
            return;
        }
        if self.is_computed_by_function(declaration) {
            trace.found.lists.push(symbol);
        } else {
            trace.found.named.push(symbol);
        }
    }

    fn trace_name(&mut self, expression: P<Node>, place: &Place, trace: &mut Trace) {
        let Some(symbol) = self.symbol_at(expression) else {
            return;
        };
        self.trace_list(symbol, place, trace);
        let mut is_open = symbol.declarations().is_empty();
        for &named in symbol.declarations() {
            is_open |= self.trace_declaration(named, place, trace);
        }
        if is_open && expression.kind() == Kind::PropertyAccessExpression {
            self.trace_source(expression, Some(place), trace);
        }
    }

    fn trace_slot(&mut self, expression: P<Node>, place: &Place, trace: &mut Trace) {
        let mut inner = expression;
        loop {
            let outer = without_choices(inner);
            let slot = self.slot_of(outer);
            let annotations = [
                slot.and_then(annotation_of),
                asserted_annotation_of(outer),
                returning_function_of(outer).and_then(|function| function.type_node()),
            ];
            for annotation in annotations.into_iter().flatten() {
                if self.trace_annotation(annotation, place, trace)
                    && let Some(call) = calling(outer)
                {
                    self.trace_call(call, Some(outer), place, trace);
                }
            }
            let checked = slot
                .filter(|slot| slot.kind() == Kind::PropertyAssignment)
                .and_then(|slot| slot.initializer());
            let others = checked
                .into_iter()
                .chain(assigned_target_of(outer))
                .chain(alternatives_to(inner));
            for source in others {
                self.trace_expression(source, Some(place), trace);
            }
            let returning =
                returning_function_of(outer).filter(|function| function.type_node().is_none());
            let is_traced = !trace.found.named.is_empty() || !trace.found.lists.is_empty();
            match container_of(outer).or(returning) {
                Some(container) if slot.is_none() && !is_traced => inner = container,
                _ => return,
            }
        }
    }

    pub fn expected_symbols_of(&mut self, expression: P<Node>, t: P<Type>) -> Traced {
        let mut trace = Trace::default();
        let place = self.values_taken_by(t);
        if place.is_empty() {
            return trace.found;
        }
        if let Some(peer) = comparison_peer_of(expression) {
            self.trace_expression(peer, None, &mut trace);
        } else if self.contextual_type(expression).is_some() {
            self.trace_slot(expression, &place, &mut trace);
        } else if let Some(annotation) = asserted_annotation_of(expression) {
            self.trace_annotation(annotation, &place, &mut trace);
        }
        let mut found = trace.found;
        found.named.extend(Self::alias_of(t));
        found.named = unique(found.named);
        found
    }
}
