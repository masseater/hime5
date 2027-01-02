use std::rc::Rc;

use tsrs_ast::{FunctionFlags, Kind, Node, Symbol};
use tsrs_checker::Type;
use tsrs_core::P;

use super::parts::{Step, Written};
use super::produced::is_async;
use super::slots::{
    annotation_of, asserted_annotation_of, assigned_target_of, calling, defaulted_name_of,
    returning_function_of, without_choices,
};
use super::{Reader, vocabulary_of};
use crate::syntax;

type Open = (P<Symbol>, usize);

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
    Some((list, Step::Element(Some(index))))
}

fn property_step_of(value: P<Node>) -> Option<(P<Node>, Step)> {
    let (object, name) = syntax::object_given(value)?;
    Some((object, Step::Property(name?, Some(object))))
}

fn wrapped_step_of(returned: P<Node>, function: P<Node>) -> Option<Step> {
    if !tsrs_ast::get_function_flags(Some(function)).intersects(FunctionFlags::Generator) {
        return is_async(function).then_some(Step::Argument(0));
    }
    let is_yielded = returned
        .parent()
        .is_some_and(|parent| parent.kind() == Kind::YieldExpression);
    Some(Step::Argument(usize::from(!is_yielded)))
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

fn defaulted_by(outer: P<Node>) -> Option<P<Node>> {
    outer.parent().filter(|parent| {
        parent.kind() == Kind::BindingElement && parent.initializer() == Some(outer)
    })
}

pub fn is_default(expression: P<Node>) -> bool {
    let outer = without_choices(expression);
    defaulted_by(outer).is_some() || defaulted_name_of(outer).is_some()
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

pub fn element_taken_by(slot: P<Node>, call: P<Node>, argument: P<Node>) -> Option<Step> {
    let given = syntax::arguments_of(call);
    let index = given.iter().take_while(|&&given| given != argument).count();
    syntax::is_rest(slot).then(|| Step::Element(Some(syntax::position_within(slot, index))))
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
                Step::Argument(_) | Step::Parameter(_) | Step::Parameters | Step::Returned => {
                    return None;
                }
            };
        }
        Some(t)
    }

    fn reached_by(&mut self, taken: &Written, inward: &[Step]) -> (Vec<Written>, Vec<Open>) {
        let mut reached = Vec::new();
        self.reach(taken, inward, &mut reached);
        let mut parts = Vec::new();
        let mut open = Vec::new();
        for (leaf, left) in reached {
            match self.unfilled_in(&leaf) {
                Some(wanted) => open.push((wanted, left)),
                None => parts.push(leaf),
            }
        }
        (parts, open)
    }

    fn filled_by_place(
        &mut self,
        function: P<Node>,
        taken: &Written,
        returned: P<Type>,
        places: &[Written],
    ) -> Written {
        let parameters = syntax::parameters_filled_by(function);
        let mut bindings = taken.bindings.to_vec();
        bindings.extend(self.filled_from(parameters, returned, places));
        Written::bound_by(taken.node, Rc::from(bindings))
    }

    pub fn filled_around(&mut self, call: P<Node>, function: P<Node>, taken: Written) -> Written {
        let is_filled = syntax::parameters_filled_by(function)
            .iter()
            .filter_map(|parameter| self.symbol_at(parameter.name()?))
            .all(|wanted| taken.bindings.iter().any(|(named, _)| *named == wanted));
        if is_filled {
            return taken;
        }
        let Some(returned) = self.returned_type_of(call, function) else {
            return taken;
        };
        let outer = self.places_of(call).parts;
        self.filled_by_place(function, &taken, returned, &outer)
    }

    fn places_in_call(
        &mut self,
        call: P<Node>,
        argument: P<Node>,
        value: P<Node>,
        steps: &[Step],
    ) -> Places {
        let Some((slot, annotation)) = self
            .argument_slot(argument)
            .and_then(|slot| Some((slot, annotation_of(slot)?)))
        else {
            return Places::default();
        };
        let Some(function) = slot.parent() else {
            return Places::default();
        };
        let taken = self.inferred_by(call, function, annotation, Some(value));
        let mut inward = steps.to_vec();
        inward.extend(element_taken_by(slot, call, argument));
        inward.reverse();
        let (parts, open) = self.reached_by(&taken, &inward);
        if !self.is_open(annotation) {
            return Places {
                parts,
                ..Places::default()
            };
        }
        let Some(returned) = self.returned_type_of(call, function) else {
            return Places::default();
        };
        let outer = self.places_of(call).parts;
        let filled = self.filled_by_place(function, &taken, returned, &outer);
        let (filled, left_open) = self.reached_by(&filled, &inward);
        let is_filled = left_open.is_empty() && !filled.is_empty();
        let Some(&(wanted, left)) = open.iter().min_by_key(|(_, left)| left) else {
            return Places {
                parts: if is_filled { filled } else { parts },
                is_handed: true,
                ..Places::default()
            };
        };
        let remaining = &inward[inward.len() - left..];
        let mut parts = parts;
        let mut unwritten = Vec::new();
        for place in &outer {
            for given in self.given_to(wanted, returned, place) {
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
            parts: if is_filled { filled } else { parts },
            unwritten,
            is_handed: true,
        }
    }

    fn anchors_of(&mut self, outer: P<Node>, value: P<Node>, steps: &[Step]) -> Option<Places> {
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
            return Some(self.places_in_call(call, outer, value, steps));
        } else if let Some(target) = assigned_target_of(outer) {
            anchors = self.written_at(target);
        } else if let Some(element) = defaulted_by(outer) {
            anchors = self.written_at_declaration(element);
        } else if property_step_of(outer).is_none() {
            anchors = self.slot_of(outer).map_or_else(Vec::new, |slot| {
                annotation_of(slot).map_or_else(
                    || self.written_for_parameter(slot),
                    |annotation| vec![Written::new(annotation)],
                )
            });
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
        let value = without_choices(expression);
        let mut outer = value;
        let found = loop {
            if let Some(places) = self.anchors_of(outer, value, &steps) {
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

    fn vocabulary_type_in(&mut self, parts: &[Written]) -> Option<P<Type>> {
        parts.iter().find_map(|part| {
            let whole = self.type_written(part);
            if vocabulary_of(whole).is_some() {
                return Some(whole);
            }
            self.leaves_of(part).iter().find_map(|leaf| {
                let t = self.type_written(leaf);
                vocabulary_of(t).map(|_| t)
            })
        })
    }

    pub fn listed_type_of(&mut self, expression: P<Node>) -> Option<P<Type>> {
        element_step_of(without_choices(expression))?;
        let given = self.contextual_type(expression)?;
        let value = syntax::literal_value_at(expression)?;
        if vocabulary_of(given).is_some() && !self.accepted_by(given).takes_any(value) {
            return None;
        }
        let places = self.places_of(expression);
        self.vocabulary_type_in(&places.parts)
    }

    pub fn defaulted_type_of(&mut self, expression: P<Node>) -> Option<P<Type>> {
        if !is_default(expression) {
            return None;
        }
        let places = self.places_of(expression);
        self.vocabulary_type_in(&places.parts)
    }

    pub fn handed_type_of(&mut self, expression: P<Node>) -> Option<P<Type>> {
        if !self.is_given_openly(expression) {
            return None;
        }
        let places = self.places_of(expression);
        if !places.is_handed {
            return None;
        }
        let written = self.vocabulary_type_in(&places.parts);
        let mut unwritten = places.unwritten.into_iter();
        written.or_else(|| unwritten.find(|&t| vocabulary_of(t).is_some()))
    }
}
