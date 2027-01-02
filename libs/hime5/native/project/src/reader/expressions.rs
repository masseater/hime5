use std::borrow::Cow;
use std::rc::Rc;

use tsrs_ast::{Kind, Node, Symbol};
use tsrs_checker::{SignatureKind, Type};
use tsrs_core::P;

use super::Reader;
use super::slots::{annotation_of, calling, without_choices};
use super::written::{Bindings, Step, Written};
use crate::syntax;

fn declaring_type_of(member: P<Node>) -> Option<P<Node>> {
    let mut enclosing = member.parent();
    while let Some(found) = enclosing {
        if matches!(
            found.kind(),
            Kind::InterfaceDeclaration | Kind::ClassDeclaration
        ) {
            return Some(found);
        }
        enclosing = found.parent();
    }
    None
}

fn receiver_of(call: P<Node>, function: P<Node>) -> Option<P<Node>> {
    let callee = syntax::callee_of(call)?;
    match callee.kind() {
        _ if function.kind() == Kind::CallSignature => Some(callee),
        Kind::PropertyAccessExpression => callee.expression(),
        Kind::SuperKeyword => Some(callee),
        _ => None,
    }
}

fn stated_key_of(access: P<Node>) -> Option<Cow<'static, str>> {
    let key = if access.kind() == Kind::ElementAccessExpression {
        Some(access.as_element_access_expression().argument_expression)
            .filter(|&index| tsrs_ast::is_string_literal_like(index))
    } else {
        access.name()
    }?;
    Some(Cow::Borrowed(key.text()))
}

fn position_step_of(access: P<Node>) -> Option<Step> {
    (access.kind() == Kind::ElementAccessExpression).then(|| {
        let index = access.as_element_access_expression().argument_expression;
        let position = (index.kind() == Kind::NumericLiteral)
            .then(|| index.text().parse().ok())
            .flatten();
        Step::Element(position.unwrap_or_default())
    })
}

fn parameters_filled_by(function: P<Node>) -> &'static [P<Node>] {
    if function.kind() != Kind::Constructor {
        return function.type_parameters();
    }
    function
        .parent()
        .map_or(&[], |class| class.type_parameters())
}

fn is_callback(argument: P<Node>) -> bool {
    matches!(
        argument.kind(),
        Kind::ArrowFunction | Kind::FunctionExpression
    )
}

fn is_annotated(function: P<Node>) -> bool {
    function.type_node().is_some()
        || function
            .parameters()
            .iter()
            .any(|parameter| parameter.type_node().is_some())
}

#[derive(Default)]
struct Candidates {
    values: Vec<Written>,
    functions: Vec<Written>,
}

impl Reader<'_> {
    fn is_written_alike(&mut self, left: &Written, right: &Written) -> bool {
        if left.node == right.node {
            return true;
        }
        let named = self.referenced(left.node);
        named.is_some()
            && left.arguments().is_empty()
            && right.arguments().is_empty()
            && named == self.referenced(right.node)
    }

    pub fn only_of(&mut self, given: &[Written]) -> Option<Written> {
        let given: Vec<_> = given.iter().map(|one| self.resolved_type(one)).collect();
        let (first, others) = given.split_first()?;
        others
            .iter()
            .all(|other| self.is_written_alike(first, other))
            .then(|| first.clone())
    }

    fn given_types_of(&mut self, call: P<Node>, function: P<Node>) -> Vec<(P<Symbol>, Written)> {
        parameters_filled_by(function)
            .iter()
            .zip(call.type_arguments())
            .filter_map(|(parameter, &given)| {
                Some((self.symbol_at(parameter.name()?)?, Written::new(given)))
            })
            .collect()
    }

    fn held_by_callee(&mut self, call: P<Node>, function: P<Node>) -> Option<Bindings> {
        let callee = syntax::callee_of(call).filter(|_| function.kind() == Kind::FunctionType)?;
        let called = self.written_at(callee);
        called
            .iter()
            .flat_map(|called| self.unfolded(called))
            .find(|called| called.node == function)
            .map(|called| called.bindings)
    }

    fn written_receivers_of(&mut self, call: P<Node>, function: P<Node>) -> Vec<Written> {
        if call.kind() == Kind::NewExpression && function.kind() == Kind::Constructor {
            let class = call.expression().and_then(|class| self.symbol_at(class));
            return class
                .and_then(|class| class.value_declaration())
                .filter(|class| class.kind() == Kind::ClassDeclaration)
                .map(Written::new)
                .into_iter()
                .collect();
        }
        receiver_of(call, function).map_or_else(Vec::new, |receiver| self.written_at(receiver))
    }

    fn held_by_receiver(&mut self, call: P<Node>, function: P<Node>) -> Vec<(P<Symbol>, Written)> {
        let Some(owner) =
            declaring_type_of(function).filter(|owner| !owner.type_parameters().is_empty())
        else {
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
            for (name, held) in syntax::values_given_in(value) {
                if let Some(property) = self.property_of(declared, &name) {
                    let t = self.type_of(property);
                    self.is_read_from_value((wanted, t), held, besides, found);
                }
            }
            return true;
        }
        if value.kind() == Kind::ArrayLiteralExpression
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

    fn given_by_arguments(
        &mut self,
        wanted: P<Symbol>,
        call: P<Node>,
        besides: Option<P<Node>>,
    ) -> Option<Written> {
        let mut found = Candidates::default();
        for &argument in syntax::arguments_of(call) {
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
        if found.values.is_empty() {
            return self.only_of(&found.functions);
        }
        self.only_of(&found.values)
    }

    fn annotated_by(&mut self, call: P<Node>, function: P<Node>, annotation: P<Node>) -> Written {
        let mut bindings = self.given_types_of(call, function);
        match self.held_by_callee(call, function) {
            Some(held) => bindings.extend(held.iter().cloned()),
            None => bindings.extend(self.held_by_receiver(call, function)),
        }
        Written {
            node: annotation,
            bindings: Rc::from(bindings),
        }
    }

    pub fn inferred_by(
        &mut self,
        call: P<Node>,
        function: P<Node>,
        annotation: P<Node>,
        besides: Option<P<Node>>,
    ) -> Written {
        let written = self.annotated_by(call, function, annotation);
        if !call.type_arguments().is_empty() || !self.is_open(annotation) {
            return written;
        }
        let mut bindings = written.bindings.to_vec();
        for parameter in function.type_parameters() {
            let wanted = parameter.name().and_then(|name| self.symbol_at(name));
            bindings.extend(wanted.and_then(|wanted| {
                Some((wanted, self.given_by_arguments(wanted, call, besides)?))
            }));
        }
        Written {
            node: annotation,
            bindings: Rc::from(bindings),
        }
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
        let found = read(self, node);
        self.written.insert(node, found.clone());
        found
    }

    fn written_by_value(&mut self, declaration: P<Node>) -> Vec<Written> {
        match declaration.kind() {
            Kind::VariableDeclaration => match syntax::looped_list_of(declaration) {
                Some(list) => self.written_below(list, &Step::Element(0)),
                None => declaration
                    .initializer()
                    .map_or_else(Vec::new, |given| self.written_at(given)),
            },
            Kind::PropertyAssignment
            | Kind::PropertyDeclaration
            | Kind::ShorthandPropertyAssignment => syntax::value_given_by(declaration)
                .map_or_else(Vec::new, |given| self.written_at(given)),
            Kind::Parameter => self.written_for_parameter(declaration),
            Kind::BindingElement => self.written_for_binding(declaration),
            _ => Vec::new(),
        }
    }

    fn written_for_binding(&mut self, element: P<Node>) -> Vec<Written> {
        let Some(pattern) = element.parent() else {
            return Vec::new();
        };
        let step = if pattern.kind() == Kind::ArrayBindingPattern {
            pattern
                .elements()
                .iter()
                .position(|&held| held == element)
                .map(Step::Element)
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
        let functions: Vec<_> = if calling(callback).is_some() {
            self.argument_slot(callback)
                .and_then(annotation_of)
                .map(|annotation| written.beside(annotation))
                .into_iter()
                .collect()
        } else {
            self.places_of(callback).parts
        };
        functions
            .iter()
            .flat_map(|function| self.parts_after(function, &Step::Parameters))
            .find(|called| declared.parent() == Some(called.node))
            .map_or_else(|| written.clone(), |called| called.beside(written.node))
    }

    fn written_for_parameter(&mut self, parameter: P<Node>) -> Vec<Written> {
        let Some(callback) = parameter.parent() else {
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
            Some((call, function)) => self.inferred_by(call, function, annotation, Some(outer)),
            None => Written::new(annotation),
        };
        let written = self.bound_by_place(outer, declared, written);
        if syntax::is_rest(declared) && !syntax::is_rest(parameter) {
            let position = syntax::position_within(declared, index);
            return self.parts_after(&written, &Step::Element(position));
        }
        vec![written]
    }

    fn written_below(&mut self, held: P<Node>, step: &Step) -> Vec<Written> {
        self.written_at(held)
            .iter()
            .flat_map(|held| self.parts_after(held, step))
            .collect()
    }

    fn written_by_call(&mut self, call: P<Node>) -> Vec<Written> {
        let Some((function, returned)) = self
            .signature_declaration(call)
            .filter(|&function| tsrs_ast::is_function_like(function))
            .and_then(|function| Some((function, function.type_node()?)))
        else {
            return Vec::new();
        };
        vec![self.inferred_by(call, function, returned, None)]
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
            Kind::NewExpression if !expression.type_arguments().is_empty() => {
                vec![Written::new(expression)]
            }
            Kind::CallExpression => self.written_once(expression, Self::written_by_call),
            Kind::ThisKeyword => syntax::enclosing_class_of(expression)
                .map(Written::new)
                .into_iter()
                .collect(),
            Kind::SuperKeyword => syntax::enclosing_class_of(expression)
                .and_then(tsrs_ast::get_class_extends_heritage_element)
                .map(Written::new)
                .into_iter()
                .collect(),
            Kind::ArrowFunction | Kind::FunctionExpression if is_annotated(expression) => {
                vec![Written::new(expression)]
            }
            Kind::Identifier => self
                .value_symbol_at(expression)
                .and_then(|symbol| symbol.value_declaration())
                .map_or_else(Vec::new, |declaration| {
                    self.written_at_declaration(declaration)
                }),
            Kind::PropertyAccessExpression | Kind::ElementAccessExpression => {
                self.written_by_access(expression)
            }
            _ => Vec::new(),
        }
    }

    fn written_by_access(&mut self, access: P<Node>) -> Vec<Written> {
        let step = stated_key_of(access)
            .map(|name| Step::Property(name, None))
            .or_else(|| position_step_of(access));
        let found = access
            .expression()
            .zip(step)
            .map_or_else(Vec::new, |(held, step)| self.written_below(held, &step));
        if !found.is_empty() {
            return self.narrowed(access, found);
        }
        self.symbol_at(access)
            .and_then(|symbol| symbol.value_declaration())
            .map_or_else(Vec::new, |declaration| {
                self.written_at_declaration(declaration)
            })
    }

    fn narrowed(&mut self, access: P<Node>, found: Vec<Written>) -> Vec<Written> {
        let Some((held, name)) = access.expression().zip(stated_key_of(access)) else {
            return found;
        };
        let t = self.type_at(held);
        let members = if t.is_union() { t.types() } else { &[t] };
        let declarations: Vec<_> = members
            .iter()
            .filter_map(|&member| self.property_of(member, &name))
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
