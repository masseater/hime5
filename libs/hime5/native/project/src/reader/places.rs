use std::borrow::Cow;
use std::rc::Rc;

use tsrs_ast::{FunctionFlags, Kind, Node, Symbol};
use tsrs_checker::Type;
use tsrs_core::P;

use super::slots::{
    annotation_of, asserted_annotation_of, assigned_target_of, calling, is_rest,
    returning_function_of, without_choices,
};
use super::written::{Step, Written};
use super::{Reader, vocabulary_of};
use crate::syntax;

#[derive(Default)]
pub struct Places {
    pub parts: Vec<Written>,
    unwritten: Vec<P<Type>>,
    is_handed: bool,
}

fn element_step_of(element: P<Node>) -> Option<(P<Node>, Step)> {
    let list = element
        .parent()
        .filter(|parent| parent.kind() == Kind::ArrayLiteralExpression)?;
    let index = list.elements().iter().position(|&held| held == element)?;
    Some((list, Step::Element(index)))
}

fn property_step_of(value: P<Node>) -> Option<(P<Node>, Step)> {
    let property = if value.kind() == Kind::MethodDeclaration {
        value
    } else {
        value.parent().filter(|parent| {
            parent.kind() == Kind::PropertyAssignment && parent.initializer() == Some(value)
        })?
    };
    let object = property
        .parent()
        .filter(|object| object.kind() == Kind::ObjectLiteralExpression)?;
    let name = syntax::stated_name_of(property.name()?)?;
    Some((object, Step::Property(name, Some(object))))
}

fn is_async(function: P<Node>) -> bool {
    tsrs_ast::get_function_flags(Some(function)).intersects(FunctionFlags::Async)
}

fn wrapped_step_of(returned: P<Node>, function: P<Node>) -> Option<Step> {
    if is_async(function) {
        return Some(Step::Argument(0));
    }
    let is_yielded = returned
        .parent()
        .is_some_and(|parent| parent.kind() == Kind::YieldExpression);
    tsrs_ast::get_function_flags(Some(function))
        .intersects(FunctionFlags::Generator)
        .then_some(Step::Argument(usize::from(!is_yielded)))
}

fn awaiting(operand: P<Node>) -> Option<P<Node>> {
    operand
        .parent()
        .filter(|parent| parent.kind() == Kind::AwaitExpression)
}

fn is_awaited(call: P<Node>) -> bool {
    let outer = without_choices(call);
    awaiting(outer).is_some() || returning_function_of(outer).is_some_and(is_async)
}

fn outward(outer: P<Node>, steps: &mut Vec<Step>) -> Option<P<Node>> {
    if let Some((holder, step)) = element_step_of(outer).or_else(|| property_step_of(outer)) {
        steps.push(step);
        return Some(holder);
    }
    if let Some(awaited) = awaiting(outer) {
        return Some(awaited);
    }
    let function = returning_function_of(outer)?;
    steps.extend(wrapped_step_of(outer, function));
    steps.push(Step::Returned);
    Some(function)
}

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

fn receiver_of(call: P<Node>) -> Option<P<Node>> {
    call.expression()
        .filter(|callee| callee.kind() == Kind::PropertyAccessExpression)?
        .expression()
}

fn index_step_of(access: P<Node>) -> Step {
    let index = access.as_element_access_expression().argument_expression;
    if tsrs_ast::is_string_literal_like(index) {
        return Step::Property(Cow::Borrowed(index.text()), None);
    }
    let position = if index.kind() == Kind::NumericLiteral {
        index.text().parse().unwrap_or_default()
    } else {
        0
    };
    Step::Element(position)
}

impl Reader<'_> {
    fn returned_type_of(&mut self, call: P<Node>, function: P<Node>) -> Option<P<Type>> {
        if function.kind() == Kind::Constructor {
            let class = self.symbol_at(function.parent()?.name()?)?;
            return Some(self.declared_type(class));
        }
        let signature = self
            .checker
            .get_signature_from_declaration_exported(function);
        let returned = self
            .checker
            .get_return_type_of_signature_exported(signature);
        if is_awaited(call) {
            return self.checker.get_awaited_type_exported(returned);
        }
        Some(returned)
    }

    fn held_by_receiver(
        &mut self,
        wanted: P<Symbol>,
        call: P<Node>,
        function: P<Node>,
        entered: &mut Vec<P<Node>>,
    ) -> Vec<Written> {
        let Some(owner) = declaring_type_of(function)
            .and_then(|owner| owner.name())
            .and_then(|name| self.symbol_at(name))
        else {
            return Vec::new();
        };
        let Some(receiver) = receiver_of(call) else {
            return Vec::new();
        };
        let declared = self.declared_type(owner);
        self.written_within(receiver, entered)
            .iter()
            .flat_map(|held| self.given_to(wanted, declared, held))
            .collect()
    }

    fn annotated_by(
        &mut self,
        call: P<Node>,
        function: P<Node>,
        annotation: P<Node>,
        entered: &mut Vec<P<Node>>,
    ) -> Written {
        let mut bindings = Vec::new();
        if !call.type_arguments().is_empty() && function.kind() != Kind::Constructor {
            for (index, parameter) in function.type_parameters().iter().enumerate() {
                let symbol = parameter.name().and_then(|name| self.symbol_at(name));
                let given = call.type_arguments().get(index);
                bindings.extend(symbol.zip(given.map(|&given| Written::new(given))));
            }
        }
        if let Some(owner) = declaring_type_of(function) {
            for parameter in owner.type_parameters() {
                let Some(symbol) = parameter.name().and_then(|name| self.symbol_at(name)) else {
                    continue;
                };
                let held = self.held_by_receiver(symbol, call, function, entered);
                if let [only] = &held[..] {
                    bindings.push((symbol, only.clone()));
                }
            }
        }
        Written {
            node: annotation,
            bindings: Rc::from(bindings),
        }
    }

    fn reach(&mut self, written: &Written, steps: &[Step], reached: &mut Vec<(Written, usize)>) {
        for leaf in self.leaves_of(written) {
            if steps.is_empty() || self.unfilled_in(&leaf).is_some() {
                reached.push((leaf, steps.len()));
            } else if let Some((step, rest)) = steps.split_first() {
                for part in self.parts_after(&leaf, step) {
                    self.reach(&part, rest, reached);
                }
            }
        }
    }

    fn type_along(&mut self, given: P<Type>, steps: &[Step]) -> Option<P<Type>> {
        let mut t = given;
        for step in steps {
            t = match step {
                Step::Property(name, _) => {
                    let property = self.property_of(t, name)?;
                    self.type_of(property)
                }
                Step::Element(_) => self.element_type_of(t)?,
                Step::Argument(_) | Step::Returned => return None,
            };
        }
        Some(t)
    }

    fn places_in_call(&mut self, call: P<Node>, argument: P<Node>, steps: &[Step]) -> Places {
        let Some((slot, annotation)) = self
            .argument_slot(argument)
            .and_then(|slot| Some((slot, annotation_of(slot)?)))
        else {
            return Places::default();
        };
        let Some(function) = slot.parent() else {
            return Places::default();
        };
        let taken = self.annotated_by(call, function, annotation, &mut Vec::new());
        let mut inward = steps.to_vec();
        if is_rest(slot) {
            inward.push(Step::Element(0));
        }
        inward.reverse();
        let mut reached = Vec::new();
        self.reach(&taken, &inward, &mut reached);
        let mut parts = Vec::new();
        let mut open = Vec::new();
        for (leaf, left) in reached {
            match self.unfilled_in(&leaf) {
                Some(wanted) => open.push((wanted, left)),
                None => parts.push(leaf),
            }
        }
        let Some(&(wanted, left)) = open.iter().min_by_key(|(_, left)| left) else {
            return Places {
                parts,
                ..Places::default()
            };
        };
        let Some(returned) = self.returned_type_of(call, function) else {
            return Places::default();
        };
        let remaining = &inward[inward.len() - left..];
        let mut unwritten = Vec::new();
        for place in self.places_of(call).parts {
            for given in self.given_to(wanted, returned, &place) {
                let reached = self.parts_along(&given, remaining);
                if reached.is_empty() {
                    let given = self.type_written(&given);
                    unwritten.extend(self.type_along(given, remaining));
                }
                parts.extend(reached);
            }
        }
        let expected = self
            .contextual_type(call)
            .and_then(|given| self.type_given_to(wanted, returned, given));
        unwritten.extend(expected.and_then(|given| self.type_along(given, remaining)));
        Places {
            parts,
            unwritten,
            is_handed: true,
        }
    }

    fn anchors_of(&mut self, outer: P<Node>, steps: &[Step]) -> Option<Places> {
        let mut inward = steps.to_vec();
        let mut anchors = Vec::new();
        if let Some(asserted) = asserted_annotation_of(outer) {
            anchors.push(Written::new(asserted));
        } else if let Some((function, returned)) = returning_function_of(outer)
            .and_then(|function| Some((function, function.type_node()?)))
        {
            inward.extend(wrapped_step_of(outer, function));
            anchors.push(Written::new(returned));
        } else if let Some(call) = calling(outer) {
            return Some(self.places_in_call(call, outer, steps));
        } else if let Some(target) = assigned_target_of(outer) {
            anchors = self.written_at(target);
        } else if property_step_of(outer).is_none() {
            anchors.extend(
                self.slot_of(outer)
                    .and_then(annotation_of)
                    .map(Written::new),
            );
        }
        if anchors.is_empty() {
            return None;
        }
        inward.reverse();
        Some(Places {
            parts: anchors
                .iter()
                .flat_map(|anchor| self.parts_along(anchor, &inward))
                .collect(),
            ..Places::default()
        })
    }

    fn places_by_property(&mut self, value: P<Node>, steps: &[Step]) -> Vec<Written> {
        let annotation = property_step_of(value)
            .and_then(|_| self.slot_of(value))
            .and_then(annotation_of)
            .filter(|&annotation| !self.is_open(annotation));
        let inward: Vec<_> = steps.iter().rev().cloned().collect();
        annotation.map_or_else(Vec::new, |annotation| {
            self.parts_along(&Written::new(annotation), &inward)
        })
    }

    pub fn places_of(&mut self, expression: P<Node>) -> Places {
        let mut steps = Vec::new();
        let mut passed = Vec::new();
        let mut outer = without_choices(expression);
        let found = loop {
            if let Some(places) = self.anchors_of(outer, &steps) {
                break places;
            }
            passed.push((outer, steps.clone()));
            let Some(next) = outward(outer, &mut steps) else {
                break Places::default();
            };
            outer = without_choices(next);
        };
        if !found.parts.is_empty() || !found.unwritten.is_empty() {
            return found;
        }
        let parts = passed
            .iter()
            .map(|(value, steps)| self.places_by_property(*value, steps))
            .find(|parts| !parts.is_empty());
        Places {
            parts: parts.unwrap_or_default(),
            ..found
        }
    }

    fn is_given_openly(&mut self, expression: P<Node>) -> bool {
        let mut outer = without_choices(expression);
        while calling(outer).is_none() {
            let Some(next) = outward(outer, &mut Vec::new()) else {
                return false;
            };
            outer = without_choices(next);
        }
        self.argument_slot(outer)
            .and_then(annotation_of)
            .is_some_and(|annotation| self.is_open(annotation))
    }

    pub fn handed_type_of(&mut self, expression: P<Node>) -> Option<P<Type>> {
        if !self.is_given_openly(expression) {
            return None;
        }
        let places = self.places_of(expression);
        if !places.is_handed {
            return None;
        }
        let written = places.parts.iter().find_map(|part| {
            let whole = self.type_written(part);
            if vocabulary_of(whole).is_some() {
                return Some(whole);
            }
            self.leaves_of(part).iter().find_map(|leaf| {
                let t = self.type_written(leaf);
                vocabulary_of(t).map(|_| t)
            })
        });
        let mut unwritten = places.unwritten.into_iter();
        written.or_else(|| unwritten.find(|&t| vocabulary_of(t).is_some()))
    }

    fn written_by_declaration(
        &mut self,
        declaration: P<Node>,
        entered: &mut Vec<P<Node>>,
    ) -> Vec<Written> {
        if let Some(annotation) = annotation_of(declaration) {
            return vec![Written::new(annotation)];
        }
        if entered.contains(&declaration) {
            return Vec::new();
        }
        entered.push(declaration);
        match declaration.kind() {
            Kind::VariableDeclaration => match syntax::looped_list_of(declaration) {
                Some(list) => self.written_below(list, &Step::Element(0), entered),
                None => declaration
                    .initializer()
                    .map_or_else(Vec::new, |given| self.written_within(given, entered)),
            },
            Kind::Parameter => self.written_for_parameter(declaration, entered),
            Kind::BindingElement => self.written_for_binding(declaration, entered),
            _ => Vec::new(),
        }
    }

    fn written_for_binding(
        &mut self,
        element: P<Node>,
        entered: &mut Vec<P<Node>>,
    ) -> Vec<Written> {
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
        self.written_by_declaration(held, entered)
            .iter()
            .flat_map(|held| self.parts_after(held, &step))
            .collect()
    }

    fn written_for_parameter(
        &mut self,
        parameter: P<Node>,
        entered: &mut Vec<P<Node>>,
    ) -> Vec<Written> {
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
            .and_then(|function| {
                let parameters = function.parameters();
                let last = parameters.last().filter(|&&last| is_rest(last));
                parameters.get(index).or(last).copied()
            })
            .and_then(|declared| Some((declared, declared.type_node()?)))
        else {
            return Vec::new();
        };
        let called =
            calling(outer).and_then(|call| Some((call, self.signature_declaration(call)?)));
        let written = match called {
            Some((call, function)) => self.annotated_by(call, function, annotation, entered),
            None => Written::new(annotation),
        };
        if is_rest(declared) && !is_rest(parameter) {
            return self.parts_after(&written, &Step::Element(0));
        }
        vec![written]
    }

    fn written_below(
        &mut self,
        held: P<Node>,
        step: &Step,
        entered: &mut Vec<P<Node>>,
    ) -> Vec<Written> {
        self.written_within(held, entered)
            .iter()
            .flat_map(|held| self.parts_after(held, step))
            .collect()
    }

    fn written_by_call(&mut self, call: P<Node>, entered: &mut Vec<P<Node>>) -> Vec<Written> {
        let Some((function, returned)) = self
            .signature_declaration(call)
            .filter(|&function| tsrs_ast::is_function_like(function))
            .and_then(|function| Some((function, function.type_node()?)))
        else {
            return Vec::new();
        };
        vec![self.annotated_by(call, function, returned, entered)]
    }

    fn written_within(&mut self, expression: P<Node>, entered: &mut Vec<P<Node>>) -> Vec<Written> {
        if let Some(asserted) = syntax::asserted_type_of(expression) {
            return vec![Written::new(asserted)];
        }
        match expression.kind() {
            Kind::ParenthesizedExpression | Kind::NonNullExpression => expression
                .expression()
                .map_or_else(Vec::new, |inner| self.written_within(inner, entered)),
            Kind::AwaitExpression => {
                let Some(inner) = expression.expression() else {
                    return Vec::new();
                };
                self.written_below(inner, &Step::Argument(0), entered)
            }
            Kind::NewExpression if !expression.type_arguments().is_empty() => {
                vec![Written::new(expression)]
            }
            Kind::CallExpression => self.written_by_call(expression, entered),
            Kind::Identifier => self
                .symbol_at(expression)
                .and_then(|symbol| symbol.value_declaration())
                .map_or_else(Vec::new, |declaration| {
                    self.written_by_declaration(declaration, entered)
                }),
            Kind::PropertyAccessExpression | Kind::ElementAccessExpression => {
                self.written_by_access(expression, entered)
            }
            _ => Vec::new(),
        }
    }

    fn written_by_access(&mut self, access: P<Node>, entered: &mut Vec<P<Node>>) -> Vec<Written> {
        let step = match access.kind() {
            Kind::ElementAccessExpression => Some(index_step_of(access)),
            _ => access
                .name()
                .map(|name| Step::Property(Cow::Borrowed(name.text()), None)),
        };
        let found = access
            .expression()
            .zip(step)
            .map_or_else(Vec::new, |(held, step)| {
                self.written_below(held, &step, entered)
            });
        if !found.is_empty() {
            return found;
        }
        self.symbol_at(access)
            .and_then(|symbol| symbol.value_declaration())
            .and_then(annotation_of)
            .map(Written::new)
            .into_iter()
            .collect()
    }

    pub fn written_at(&mut self, expression: P<Node>) -> Vec<Written> {
        self.written_within(expression, &mut Vec::new())
    }

    pub fn written_at_declaration(&mut self, declaration: P<Node>) -> Vec<Written> {
        self.written_by_declaration(declaration, &mut Vec::new())
    }
}
