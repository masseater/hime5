use std::borrow::Cow;
use std::rc::Rc;

use tsrs_ast::{Kind, Node, Symbol};
use tsrs_checker::{SignatureKind, Type};
use tsrs_core::P;

use super::Reader;
use super::constructed::is_constructor;
use super::parts::{Bindings, Step, Written, distinct};
use super::places::element_taken_by;
use super::slots::{annotation_of, calling, enclosing_function_of, without_choices};
use super::values::literal_value_of;
use super::written::steps_named_by;
use crate::syntax;

const GENERATORS: [&str; 2] = ["AsyncGenerator", "Generator"];
const RETURNED_BY_GENERATOR: usize = 1;
const TAKEN_BY_YIELD: usize = 2;

fn receiver_of(call: P<Node>, function: P<Node>) -> Option<P<Node>> {
    let callee = syntax::callee_of(call)?;
    match callee.kind() {
        _ if function.kind() == Kind::CallSignature => Some(callee),
        Kind::PropertyAccessExpression | Kind::ElementAccessExpression => callee.expression(),
        Kind::SuperKeyword => Some(callee),
        _ => None,
    }
}

const fn is_held_by_callee(function: Kind) -> bool {
    matches!(
        function,
        Kind::ArrowFunction
            | Kind::FunctionExpression
            | Kind::FunctionType
            | Kind::MethodDeclaration
            | Kind::MethodSignature
    )
}

fn is_callback(argument: P<Node>) -> bool {
    matches!(
        argument.kind(),
        Kind::ArrowFunction | Kind::FunctionExpression
    )
}

#[derive(Default)]
struct Candidates {
    objects: Vec<Written>,
    values: Vec<Written>,
    functions: Vec<Written>,
}

impl Reader<'_> {
    fn is_written_alike(&mut self, left: &Written, right: &Written) -> bool {
        if left.held().is_some() || right.held().is_some() {
            return left.is_same_as(right);
        }
        if left.node == right.node {
            return true;
        }
        let kind = left.node.kind();
        if tsrs_ast::is_keyword_kind(kind) {
            return kind == right.node.kind();
        }
        let named = self.referenced(left.node);
        if named.is_none() || named != self.referenced(right.node) {
            return false;
        }
        let (given, other) = (left.arguments(), right.arguments());
        given.len() == other.len()
            && given.iter().zip(&other).all(|(given, other)| {
                let (given, other) = (self.resolved_type(given), self.resolved_type(other));
                self.is_written_alike(&given, &other)
            })
    }

    pub fn only_of(&mut self, given: &[Written]) -> Option<Written> {
        let given: Vec<_> = given.iter().map(|one| self.resolved_type(one)).collect();
        let (first, others) = given.split_first()?;
        others
            .iter()
            .all(|other| self.is_written_alike(first, other))
            .then(|| first.clone())
    }

    pub fn zipped(
        &mut self,
        parameters: &[P<Node>],
        given: &[Written],
    ) -> Vec<(P<Symbol>, Written)> {
        parameters
            .iter()
            .zip(given)
            .filter_map(|(parameter, given)| {
                Some((self.symbol_at(parameter.name()?)?, given.clone()))
            })
            .collect()
    }

    fn given_types_of(&mut self, call: P<Node>, function: P<Node>) -> Vec<(P<Symbol>, Written)> {
        if is_constructor(function.kind()) {
            return self.constructed_types_of(call, function);
        }
        let given: Vec<_> = call
            .type_arguments()
            .iter()
            .map(|&given| Written::new(given))
            .collect();
        self.zipped(function.type_parameters(), &given)
    }

    fn held_by_callee(&mut self, call: P<Node>, function: P<Node>) -> Option<Bindings> {
        let callee = syntax::callee_of(call).filter(|_| is_held_by_callee(function.kind()))?;
        self.written_at(callee)
            .iter()
            .flat_map(|called| self.unfolded(called))
            .find(|called| called.node == function)
            .map(|called| called.bindings)
    }

    fn written_receivers_of(&mut self, call: P<Node>, function: P<Node>) -> Vec<Written> {
        receiver_of(call, function).map_or_else(Vec::new, |receiver| self.written_at(receiver))
    }

    fn held_by_receiver(&mut self, call: P<Node>, function: P<Node>) -> Vec<(P<Symbol>, Written)> {
        let Some(owner) = syntax::declaring_type_of(function).filter(|owner| {
            !is_constructor(function.kind()) && !owner.type_parameters().is_empty()
        }) else {
            return Vec::new();
        };
        let Some(symbol) = owner.name().and_then(|name| self.symbol_at(name)) else {
            return Vec::new();
        };
        let declared = self.declared_type(symbol);
        let receivers = self.written_receivers_of(call, function);
        self.filled_from(owner.type_parameters(), declared, &receivers)
    }

    pub fn filled_from(
        &mut self,
        parameters: &[P<Node>],
        returned: P<Type>,
        given: &[Written],
    ) -> Vec<(P<Symbol>, Written)> {
        parameters
            .iter()
            .filter_map(|parameter| {
                let wanted = self.symbol_at(parameter.name()?)?;
                let held: Vec<_> = given
                    .iter()
                    .flat_map(|given| self.given_to(wanted, returned, given))
                    .collect();
                Some((wanted, self.only_of(&held)?))
            })
            .collect()
    }

    fn is_called(&mut self, t: P<Type>) -> bool {
        !self.signatures_of(t, SignatureKind::Call).is_empty()
    }

    fn is_read_from_value(
        &mut self,
        (wanted, declared): (P<Symbol>, P<Type>),
        value: P<Node>,
        besides: Option<P<Node>>,
        found: &mut Candidates,
    ) -> bool {
        if syntax::is_object(value) {
            if declared.symbol() == Some(wanted)
                && !besides.is_some_and(|besides| syntax::is_within(besides, value))
            {
                found.objects.extend(self.written_at(value));
            }
            for (name, held) in syntax::values_given_in(value) {
                if let Some(property) = self.property_of(declared, &name) {
                    let t = self.type_of(property);
                    self.is_read_from_value((wanted, t), held, besides, found);
                }
            }
            return true;
        }
        if value.kind() == Kind::ArrayLiteralExpression
            && declared.symbol() != Some(wanted)
            && let Some(t) = self.element_type_of(declared)
        {
            return value
                .elements()
                .iter()
                .all(|&held| self.is_read_from_value((wanted, t), held, besides, found));
        }
        let is_besides = besides.is_some_and(|besides| syntax::is_within(besides, value));
        if is_besides || syntax::literal_value_at(value).is_some() {
            return true;
        }
        let given: Vec<_> = self
            .written_at(value)
            .iter()
            .flat_map(|given| self.given_to(wanted, declared, given))
            .collect();
        let given = self.only_of(&given);
        if is_callback(value) || self.is_called(declared) {
            found.functions.extend(given);
            return true;
        }
        let is_read = given.is_some();
        found.values.extend(given);
        is_read
    }

    fn key_given_to(&mut self, wanted: P<Symbol>, call: P<Node>) -> Option<Written> {
        if !wanted.declarations().iter().copied().any(syntax::is_key) {
            return None;
        }
        syntax::arguments_of(call)
            .iter()
            .find(|&&argument| {
                let annotation = self.argument_slot(argument).and_then(annotation_of);
                let named = annotation.and_then(|annotation| self.referenced(annotation));
                let t = self.type_at(argument);
                named == Some(wanted) && literal_value_of(t).is_some()
            })
            .map(|&argument| Written::new(argument))
    }

    fn given_by_arguments(
        &mut self,
        wanted: P<Symbol>,
        call: P<Node>,
        besides: Option<P<Node>>,
    ) -> Option<Written> {
        if let Some(key) = self.key_given_to(wanted, call) {
            return Some(key);
        }
        let mut found = Candidates::default();
        for &argument in syntax::arguments_of(call).iter() {
            if Some(argument) == besides {
                continue;
            }
            let annotation = self.argument_slot(argument).and_then(annotation_of)?;
            if !self.referenced_symbols(annotation).contains(&wanted) {
                continue;
            }
            let declared = self.type_from(annotation);
            if !self.is_read_from_value((wanted, declared), argument, besides, &mut found) {
                return None;
            }
        }
        let given = [found.values, found.functions, found.objects]
            .into_iter()
            .find(|given| !given.is_empty())?;
        self.only_of(&given)
    }

    fn receiver_named_in(
        &mut self,
        call: P<Node>,
        function: P<Node>,
    ) -> Option<(P<Symbol>, Written)> {
        let declaring = syntax::declaring_type_of(function)?.name()?;
        let receivers = self.written_receivers_of(call, function);
        Some((self.symbol_at(declaring)?, Written::any_of(receivers)?))
    }

    fn annotated_by(&mut self, call: P<Node>, function: P<Node>, annotation: P<Node>) -> Written {
        let mut bindings = self.given_types_of(call, function);
        match self.held_by_callee(call, function) {
            Some(held) => bindings.extend(held.iter().cloned()),
            None => bindings.extend(self.held_by_receiver(call, function)),
        }
        if syntax::names_its_receiver(annotation) {
            bindings.extend(self.receiver_named_in(call, function));
        }
        Written::bound_by(annotation, Rc::from(bindings))
    }

    pub fn inferred_types_of(
        &mut self,
        call: P<Node>,
        parameters: &[P<Node>],
        besides: Option<P<Node>>,
    ) -> Vec<(P<Symbol>, Written)> {
        parameters
            .iter()
            .filter_map(|parameter| {
                let wanted = self.symbol_at(parameter.name()?)?;
                Some((wanted, self.given_by_arguments(wanted, call, besides)?))
            })
            .collect()
    }

    pub fn inferred_by(
        &mut self,
        call: P<Node>,
        function: P<Node>,
        annotation: P<Node>,
        besides: Option<P<Node>>,
    ) -> Written {
        let written = self.annotated_by(call, function, annotation);
        let parameters = syntax::parameters_filled_by(function);
        let is_stated = parameters.is_empty() || !call.type_arguments().is_empty();
        if is_stated || !self.is_open(annotation) {
            return written;
        }
        let mut bindings = written.bindings.to_vec();
        bindings.extend(self.inferred_types_of(call, parameters, besides));
        Written::bound_by(annotation, Rc::from(bindings))
    }

    pub fn written_at_declaration(&mut self, declaration: P<Node>) -> Vec<Written> {
        if declaration.kind() == Kind::FunctionDeclaration {
            return vec![Written::new(declaration)];
        }
        if let Some(annotation) = annotation_of(declaration) {
            return vec![Written::new(annotation)];
        }
        self.written_once(declaration, Self::written_by_value)
    }

    fn written_once(
        &mut self,
        node: P<Node>,
        read: fn(&mut Self, P<Node>) -> Vec<Written>,
    ) -> Vec<Written> {
        if let Some(found) = self.written.get(&node) {
            return found.clone();
        }
        self.written.insert(node, Vec::new());
        let found = distinct(read(self, node));
        self.written.insert(node, found.clone());
        found
    }

    fn written_by_value(&mut self, declaration: P<Node>) -> Vec<Written> {
        match declaration.kind() {
            Kind::VariableDeclaration => match syntax::looped_list_of(declaration) {
                Some(list) => self.written_below(list, &Step::Element(None)),
                None => declaration
                    .initializer()
                    .map_or_else(Vec::new, |given| self.written_at(given)),
            },
            Kind::PropertyAssignment
            | Kind::PropertyDeclaration
            | Kind::ShorthandPropertyAssignment => syntax::value_given_by(declaration)
                .map_or_else(Vec::new, |given| self.written_at(given)),
            Kind::Parameter => {
                let written = self.written_for_parameter(declaration);
                match declaration.initializer() {
                    Some(given) if written.is_empty() => self.written_at(given),
                    _ => written,
                }
            }
            Kind::BindingElement => self.written_for_binding(declaration),
            _ => Vec::new(),
        }
    }

    fn written_after(&mut self, held: P<Node>, position: usize) -> Vec<Written> {
        self.written_at_declaration(held)
            .iter()
            .flat_map(|held| self.branches_of(held))
            .map(|held| match held.node.kind() {
                Kind::ArrayLiteralExpression | Kind::TupleType => held.after(position),
                _ => held,
            })
            .collect()
    }

    fn written_for_binding(&mut self, element: P<Node>) -> Vec<Written> {
        let Some(pattern) = element.parent() else {
            return Vec::new();
        };
        let position = pattern.elements().iter().position(|&held| held == element);
        if element.as_binding_element().dot_dot_dot_token().is_some() {
            return pattern.parent().map_or_else(Vec::new, |held| {
                self.written_after(held, position.unwrap_or_default())
            });
        }
        let step = if pattern.kind() == Kind::ArrayBindingPattern {
            position.map(|position| Step::Element(Some(position)))
        } else {
            element
                .property_name_or_name()
                .and_then(syntax::stated_name_of)
                .map(|name| Step::Property(name, None))
        };
        let Some((step, held)) = step.zip(pattern.parent()) else {
            return Vec::new();
        };
        self.written_at_declaration(held)
            .iter()
            .flat_map(|held| self.parts_after(held, &step))
            .collect()
    }

    fn bound_by_place(
        &mut self,
        callback: P<Node>,
        declared: P<Node>,
        written: Written,
    ) -> Written {
        let resolved = self.resolved_type(&written);
        if !self.is_open(resolved.node) {
            return written;
        }
        let functions: Vec<_> = if let Some(call) = calling(callback) {
            self.argument_slot(callback)
                .and_then(|slot| Some((slot, written.beside(annotation_of(slot)?))))
                .map_or_else(Vec::new, |(slot, annotated)| {
                    let steps: Vec<_> =
                        element_taken_by(slot, call, callback).into_iter().collect();
                    self.parts_along(&annotated, &steps)
                })
        } else {
            self.places_of(callback).parts
        };
        functions
            .iter()
            .flat_map(|function| self.parts_after(function, &Step::Parameters))
            .find(|called| declared.parent() == Some(called.node))
            .map_or_else(|| written.clone(), |called| called.beside(written.node))
    }

    pub fn written_for_parameter(&mut self, parameter: P<Node>) -> Vec<Written> {
        let Some(callback) = parameter
            .parent()
            .filter(|_| parameter.kind() == Kind::Parameter)
        else {
            return Vec::new();
        };
        let outer = without_choices(callback);
        let Some(index) = callback
            .parameters()
            .iter()
            .position(|&declared| declared == parameter)
        else {
            return Vec::new();
        };
        let Some((declared, annotation)) = self
            .contextual_function_of(outer)
            .and_then(|function| syntax::parameter_at(function, index))
            .and_then(|declared| Some((declared, declared.type_node()?)))
        else {
            return Vec::new();
        };
        let called =
            calling(outer).and_then(|call| Some((call, self.signature_declaration(call)?)));
        let written = match called {
            Some((call, function)) => {
                let taken = self.inferred_by(call, function, annotation, Some(outer));
                self.filled_around(call, function, taken)
            }
            None => Written::new(annotation),
        };
        let written = self.bound_by_place(outer, declared, written);
        if syntax::is_rest(declared) && !syntax::is_rest(parameter) {
            let position = syntax::position_within(declared, index);
            return self.parts_after(&written, &Step::Element(Some(position)));
        }
        vec![written]
    }

    fn written_below(&mut self, held: P<Node>, step: &Step) -> Vec<Written> {
        self.written_at(held)
            .iter()
            .flat_map(|held| self.parts_after(held, step))
            .collect()
    }

    pub fn written_by_call(&mut self, call: P<Node>) -> Vec<Written> {
        let Some(function) = self
            .signature_declaration(call)
            .filter(|&function| tsrs_ast::is_function_like(function))
        else {
            return Vec::new();
        };
        let Some(returned) = function.type_node() else {
            let called = self.inferred_by(call, function, function, None);
            return self.returned_from(&called);
        };
        vec![self.inferred_by(call, function, returned, None)]
    }

    fn written_by_delegate(&mut self, operand: P<Node>) -> Vec<Written> {
        let written = self.written_at(operand);
        let mut iterated: Vec<_> = written
            .iter()
            .flat_map(|held| self.branches_of(held))
            .collect();
        iterated.retain(|held| {
            self.referenced(held.node)
                .is_some_and(|named| GENERATORS.contains(&named.name()))
        });
        iterated
            .iter()
            .flat_map(|held| self.parts_after(held, &Step::Argument(RETURNED_BY_GENERATOR)))
            .collect()
    }

    fn written_by_yield(&mut self, expression: P<Node>) -> Vec<Written> {
        if syntax::is_delegating(expression) {
            return expression
                .expression()
                .map_or_else(Vec::new, |operand| self.written_by_delegate(operand));
        }
        enclosing_function_of(expression)
            .and_then(|generator| generator.type_node())
            .map_or_else(Vec::new, |returned| {
                self.parts_after(&Written::new(returned), &Step::Argument(TAKEN_BY_YIELD))
            })
    }

    pub fn written_at(&mut self, expression: P<Node>) -> Vec<Written> {
        if let Some(asserted) = syntax::asserted_type_of(expression) {
            return vec![Written::new(asserted)];
        }
        match expression.kind() {
            Kind::ParenthesizedExpression | Kind::NonNullExpression => expression
                .expression()
                .map_or_else(Vec::new, |inner| self.written_at(inner)),
            Kind::AwaitExpression => {
                let Some(inner) = expression.expression() else {
                    return Vec::new();
                };
                self.written_below(inner, &Step::Argument(0))
            }
            Kind::NewExpression => self.written_once(expression, Self::written_by_new),
            Kind::CallExpression | Kind::TaggedTemplateExpression => {
                self.written_once(expression, Self::written_by_call)
            }
            Kind::YieldExpression => self.written_by_yield(expression),
            Kind::ThisKeyword => syntax::enclosing_class_of(expression)
                .map(Written::new)
                .into_iter()
                .collect(),
            Kind::SuperKeyword => syntax::enclosing_class_of(expression)
                .and_then(tsrs_ast::get_class_extends_heritage_element)
                .map(Written::new)
                .into_iter()
                .collect(),
            Kind::ArrayLiteralExpression
            | Kind::ArrowFunction
            | Kind::FunctionExpression
            | Kind::ObjectLiteralExpression => vec![Written::new(expression)],
            Kind::Identifier => self
                .value_symbol_at(expression)
                .and_then(|symbol| symbol.value_declaration())
                .map_or_else(Vec::new, |declaration| {
                    self.written_at_declaration(declaration)
                }),
            Kind::PropertyAccessExpression | Kind::ElementAccessExpression => {
                self.written_once(expression, Self::written_by_access)
            }
            _ if tsrs_ast::is_const_assertion(expression) => expression
                .expression()
                .map_or_else(Vec::new, |inner| self.written_at(inner)),
            _ if let Some(target) = syntax::assigned_by(expression) => self.written_at(target),
            _ => syntax::choices_of(expression)
                .into_iter()
                .flat_map(|choice| self.written_at(choice))
                .collect(),
        }
    }

    fn steps_along(&mut self, access: P<Node>) -> Vec<Step> {
        if access.kind() != Kind::ElementAccessExpression {
            let name = access.name().map(|name| Cow::Borrowed(name.text()));
            return name
                .map(|name| Step::Property(name, None))
                .into_iter()
                .collect();
        }
        let index = access.as_element_access_expression().argument_expression;
        let t = self.type_at(index);
        let steps = steps_named_by(self.bound_of(t).unwrap_or(t));
        if steps.is_empty() {
            return vec![Step::Element(None)];
        }
        steps
    }

    fn written_by_access(&mut self, access: P<Node>) -> Vec<Written> {
        let steps = self.steps_along(access);
        let mut found = Vec::new();
        if let Some(held) = access.expression() {
            for step in &steps {
                found.extend(self.written_below(held, step));
            }
        }
        if !found.is_empty() {
            return match &steps[..] {
                [Step::Property(name, _)] => self.narrowed(access, name, found),
                _ => found,
            };
        }
        self.symbol_at(access)
            .and_then(|symbol| symbol.value_declaration())
            .map_or_else(Vec::new, |declaration| {
                self.written_at_declaration(declaration)
            })
    }

    fn narrowed(&mut self, access: P<Node>, name: &str, found: Vec<Written>) -> Vec<Written> {
        let Some(held) = access.expression() else {
            return found;
        };
        let t = self.type_at(held);
        let members = if t.is_union() { t.types() } else { &[t] };
        let declarations: Vec<_> = members
            .iter()
            .filter_map(|&member| self.property_of(member, name))
            .flat_map(|property| property.declarations())
            .filter_map(|&declaration| annotation_of(declaration))
            .collect();
        let stated: Vec<_> = found
            .iter()
            .filter(|part| declarations.contains(&part.node))
            .cloned()
            .collect();
        if stated.is_empty() { found } else { stated }
    }
}
