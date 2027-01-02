use hime5_facts::unique;
use tsrs_ast::{Kind, Node, Symbol, SymbolFlags};
use tsrs_checker::Type;
use tsrs_core::P;

use super::Reader;
use super::slots::{
    annotation_of, asserted_annotation_of, assigned_target_of, comparison_peer_of, container_of,
    returning_function_of, schema_of, without_choices,
};
use crate::syntax;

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

fn receiver_of(call: P<Node>) -> Option<P<Node>> {
    call.expression()
        .filter(|callee| callee.kind() == Kind::PropertyAccessExpression)
        .and_then(|callee| callee.expression())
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

#[derive(Default)]
struct Trace {
    passed: Vec<P<Node>>,
    found: Vec<P<Symbol>>,
}

impl Reader<'_> {
    fn trace_annotation(&mut self, annotation: P<Node>, trace: &mut Trace) -> bool {
        let named = self.symbols_named_by(annotation);
        trace.found.extend(named.iter());
        named
            .iter()
            .any(|symbol| symbol.flags().intersects(SymbolFlags::TypeParameter))
    }

    fn trace_call(&mut self, call: P<Node>, given: Option<P<Node>>, trace: &mut Trace) {
        for &written in call.type_arguments() {
            self.trace_annotation(written, trace);
        }
        let arguments = call.arguments().iter().copied();
        for source in receiver_of(call).into_iter().chain(arguments) {
            if Some(source) != given {
                self.trace_expression(source, trace);
            }
        }
    }

    fn trace_declaration(&mut self, named: P<Node>, trace: &mut Trace) -> bool {
        let declaration = self.destructured_property_of(named).unwrap_or(named);
        if let Some(annotation) = annotation_of(declaration).or_else(|| schema_of(declaration)) {
            return self.trace_annotation(annotation, trace);
        }
        match declaration.kind() {
            Kind::VariableDeclaration => {
                let source = declaration.initializer().or_else(|| looped_list_of(named));
                if let Some(source) = source {
                    self.trace_expression(source, trace);
                }
            }
            Kind::BindingElement => {
                if let Some(held) = declaration.parent().and_then(|pattern| pattern.parent()) {
                    self.trace_declaration(held, trace);
                }
            }
            Kind::Parameter => {
                if let Some(callback) = declaration.parent()
                    && let Some(call) = calling(callback)
                {
                    self.trace_call(call, Some(callback), trace);
                }
            }
            _ => {}
        }
        false
    }

    fn trace_expression(&mut self, expression: P<Node>, trace: &mut Trace) {
        let expression = syntax::unwrapped(expression);
        if trace.passed.contains(&expression) {
            return;
        }
        trace.passed.push(expression);
        for choice in syntax::choices_of(expression) {
            self.trace_expression(choice, trace);
        }
        match expression.kind() {
            Kind::AwaitExpression => self.trace_source(expression, trace),
            Kind::NewExpression => self.trace_call(expression, None, trace),
            Kind::CallExpression => {
                let returned = self
                    .signature_declaration(expression)
                    .filter(|&declaration| tsrs_ast::is_function_like(declaration))
                    .and_then(|declaration| declaration.type_node());
                if returned.is_some_and(|returned| self.trace_annotation(returned, trace)) {
                    self.trace_call(expression, None, trace);
                }
            }
            _ => self.trace_name(expression, trace),
        }
    }

    fn trace_source(&mut self, expression: P<Node>, trace: &mut Trace) {
        if let Some(source) = expression.expression() {
            self.trace_expression(source, trace);
        }
    }

    fn trace_name(&mut self, expression: P<Node>, trace: &mut Trace) {
        let Some(symbol) = self.symbol_at(expression) else {
            if expression.kind() == Kind::ElementAccessExpression {
                self.trace_source(expression, trace);
            }
            return;
        };
        trace.found.push(symbol);
        let mut is_template = false;
        for &named in symbol.declarations() {
            is_template |= self.trace_declaration(named, trace);
        }
        if is_template && expression.kind() == Kind::PropertyAccessExpression {
            self.trace_source(expression, trace);
        }
    }

    fn slot_symbols_of(&mut self, expression: P<Node>) -> Vec<P<Symbol>> {
        let mut trace = Trace::default();
        let mut inner = expression;
        loop {
            let outer = without_choices(inner);
            let slot = self.slot_of(outer);
            let annotations = [
                slot.and_then(|slot| annotation_of(slot).or_else(|| schema_of(slot))),
                asserted_annotation_of(outer),
                returning_function_of(outer).and_then(|function| function.type_node()),
            ];
            for annotation in annotations.into_iter().flatten() {
                if self.trace_annotation(annotation, &mut trace)
                    && let Some(call) = calling(outer)
                {
                    self.trace_call(call, Some(outer), &mut trace);
                }
            }
            if let Some(target) = assigned_target_of(outer) {
                self.trace_expression(target, &mut trace);
            }
            for alternative in alternatives_to(inner) {
                self.trace_expression(alternative, &mut trace);
            }
            let returning =
                returning_function_of(outer).filter(|function| function.type_node().is_none());
            match container_of(outer).or(returning) {
                Some(container) if slot.is_none() && trace.found.is_empty() => inner = container,
                _ => return trace.found,
            }
        }
    }

    pub fn expected_symbols_of(&mut self, expression: P<Node>, t: P<Type>) -> Vec<P<Symbol>> {
        let mut found = if let Some(peer) = comparison_peer_of(expression) {
            let mut trace = Trace::default();
            self.trace_expression(peer, &mut trace);
            trace.found
        } else if self.contextual_type(expression).is_some() {
            self.slot_symbols_of(expression)
        } else {
            let asserted = asserted_annotation_of(expression);
            return asserted.map_or_else(Vec::new, |annotation| {
                self.referenced_symbols(annotation).to_vec()
            });
        };
        found.extend(Self::alias_of(t));
        unique(found)
    }
}
