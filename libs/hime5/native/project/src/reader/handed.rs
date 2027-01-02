use tsrs_ast::{FunctionFlags, Kind, Node};
use tsrs_checker::{ObjectFlags, SignatureKind, Type, TypeFlags};
use tsrs_core::P;

use super::slots::{annotation_of, calling, is_rest, returning_function_of, without_choices};
use super::{Reader, vocabulary_of};

const PASSING_ALIASES: [&str; 2] = ["Awaited", "Readonly"];

#[derive(Clone)]
enum Step {
    Property(String),
    Element(usize),
    Argument(usize),
    Returned,
}

fn element_step_of(element: P<Node>) -> Option<(P<Node>, Step)> {
    let list = element
        .parent()
        .filter(|parent| parent.kind() == Kind::ArrayLiteralExpression)?;
    let index = list.elements().iter().position(|&held| held == element)?;
    Some((list, Step::Element(index)))
}

fn property_step_of(value: P<Node>) -> Option<(P<Node>, Step)> {
    let property = value.parent().filter(|parent| {
        parent.kind() == Kind::PropertyAssignment && parent.initializer() == Some(value)
    })?;
    let name = tsrs_scanner::get_text_of_node(property.name()?);
    Some((property.parent()?, Step::Property(name)))
}

fn wrapped_step_of(returned: P<Node>, function: P<Node>) -> Option<Step> {
    let flags = tsrs_ast::get_function_flags(Some(function));
    if flags.intersects(FunctionFlags::Async) {
        return Some(Step::Argument(0));
    }
    let is_yielded = returned
        .parent()
        .is_some_and(|parent| parent.kind() == Kind::YieldExpression);
    flags
        .intersects(FunctionFlags::Generator)
        .then_some(Step::Argument(usize::from(!is_yielded)))
}

fn steps_to_argument(expression: P<Node>) -> Option<(P<Node>, Vec<Step>)> {
    let mut steps = Vec::new();
    let mut outer = without_choices(expression);
    while calling(outer).is_none() {
        if let Some((holder, step)) = element_step_of(outer).or_else(|| property_step_of(outer)) {
            steps.push(step);
            outer = without_choices(holder);
            continue;
        }
        let function =
            returning_function_of(outer).filter(|function| function.type_node().is_none())?;
        steps.extend(wrapped_step_of(outer, function));
        steps.push(Step::Returned);
        outer = without_choices(function);
    }
    Some((outer, steps))
}

impl Reader<'_> {
    fn arguments_of(&mut self, t: P<Type>) -> &'static [P<Type>] {
        if t.object_flags().intersects(ObjectFlags::Reference) {
            return self.checker.get_type_arguments_exported(t);
        }
        t.alias().map_or(&[][..], |alias| alias.type_arguments())
    }

    fn type_after(&mut self, t: P<Type>, step: &Step) -> Option<P<Type>> {
        match step {
            Step::Property(name) => self
                .property_of(t, name)
                .map(|property| self.type_of(property)),
            Step::Element(index) => {
                let at = if t.is_tuple_type() { *index } else { 0 };
                self.arguments_of(t).get(at).copied()
            }
            Step::Argument(index) => self.arguments_of(t).get(*index).copied(),
            Step::Returned => {
                let signature = *self.signatures_of(t, SignatureKind::Call).first()?;
                Some(
                    self.checker
                        .get_return_type_of_signature_exported(signature),
                )
            }
        }
    }

    fn walk_steps(&mut self, t: P<Type>, steps: &[Step], reached: &mut Vec<(P<Type>, usize)>) {
        if steps.is_empty() || t.flags().intersects(TypeFlags::TypeParameter) {
            reached.push((t, steps.len()));
        }
        if t.is_union() {
            for &member in t.types() {
                self.walk_steps(member, steps, reached);
            }
        } else if let Some((step, rest)) = steps.split_first()
            && let Some(next) = self.type_after(t, step)
        {
            self.walk_steps(next, rest, reached);
        }
    }

    fn given_for(&mut self, wanted: P<Type>, returned: P<Type>, given: P<Type>) -> Option<P<Type>> {
        if returned == wanted {
            return Some(given);
        }
        if returned.is_union() {
            return returned
                .types()
                .iter()
                .find_map(|&member| self.given_for(wanted, member, given));
        }
        if Self::alias_of(returned).is_some_and(|alias| PASSING_ALIASES.contains(&alias.name())) {
            return self
                .arguments_of(returned)
                .contains(&wanted)
                .then_some(given);
        }
        if given.is_union() {
            return given
                .types()
                .iter()
                .find_map(|&member| self.given_for(wanted, returned, member));
        }
        let held = self.arguments_of(returned);
        let filled = self.arguments_of(given);
        held.iter()
            .zip(filled)
            .find_map(|(&held, &filled)| self.given_for(wanted, held, filled))
    }

    fn filled_type_of(&mut self, call: P<Node>) -> Option<P<Type>> {
        self.type_handed_to(call)
            .or_else(|| self.awaited_return_type_of(call))
            .or_else(|| self.contextual_type(call))
    }

    fn declares_parameter(function: P<Node>, t: P<Type>) -> bool {
        t.symbol().is_some_and(|symbol| {
            symbol
                .declarations()
                .iter()
                .any(|declaration| function.type_parameters().contains(declaration))
        })
    }

    fn type_handed_to(&mut self, expression: P<Node>) -> Option<P<Type>> {
        let (argument, mut steps) = steps_to_argument(expression)?;
        let call = calling(argument).filter(|call| call.type_arguments().is_empty())?;
        let function = self
            .signature_declaration(call)
            .filter(|&function| tsrs_ast::is_function_like(function))?;
        let returned = self.type_from(function.type_node()?);
        let slot = self.slot_of(argument)?;
        let taken = self.type_from(annotation_of(slot)?);
        if is_rest(slot) {
            steps.push(Step::Element(0));
        }
        steps.reverse();
        let mut reached = Vec::new();
        self.walk_steps(taken, &steps, &mut reached);
        let (wanted, left) = reached
            .into_iter()
            .filter(|&(t, _)| Self::declares_parameter(function, t))
            .min_by_key(|&(_, left)| left)?;

        let filled = self.filled_type_of(call)?;
        let given = self.given_for(wanted, returned, filled)?;
        let mut found = Vec::new();
        self.walk_steps(given, &steps[steps.len() - left..], &mut found);
        found.first().map(|&(t, _)| t)
    }

    pub fn handed_type_of(&mut self, expression: P<Node>) -> Option<P<Type>> {
        self.type_handed_to(expression)
            .filter(|&handed| vocabulary_of(handed).is_some())
    }
}
