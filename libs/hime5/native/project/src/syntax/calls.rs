use std::borrow::Cow;
use std::{iter, slice};

use tsrs_ast::{Kind, Node};
use tsrs_core::P;

use super::names::stated_name_of;

const CHILDREN: &str = "children";
const RECEIVER: &str = "this";

pub fn is_call(node: P<Node>) -> bool {
    matches!(node.kind(), Kind::CallExpression | Kind::NewExpression)
}

pub fn callee_of(call: P<Node>) -> Option<P<Node>> {
    match call.kind() {
        Kind::CallExpression | Kind::NewExpression => call.expression(),
        Kind::TaggedTemplateExpression => Some(call.as_tagged_template_expression().tag),
        Kind::JsxOpeningElement => Some(call.as_jsx_opening_element().tag_name),
        Kind::JsxSelfClosingElement => Some(call.as_jsx_self_closing_element().tag_name),
        _ => None,
    }
}

fn arguments_in(template: P<Node>) -> Vec<P<Node>> {
    let spans = match template.kind() {
        Kind::TemplateExpression => template.as_template_expression().template_spans.nodes(),
        _ => &[],
    };
    iter::once(template)
        .chain(spans.iter().filter_map(|span| span.expression()))
        .collect()
}

pub fn arguments_of(call: P<Node>) -> Cow<'static, [P<Node>]> {
    Cow::Borrowed(match call.kind() {
        Kind::CallExpression | Kind::NewExpression => call.arguments(),
        Kind::JsxOpeningElement => slice::from_ref(&call.as_jsx_opening_element().attributes),
        Kind::JsxSelfClosingElement => {
            slice::from_ref(&call.as_jsx_self_closing_element().attributes)
        }
        Kind::TaggedTemplateExpression => {
            return Cow::Owned(arguments_in(call.as_tagged_template_expression().template));
        }
        _ => &[],
    })
}

pub fn is_rest(parameter: P<Node>) -> bool {
    parameter
        .as_parameter_declaration()
        .dot_dot_dot_token()
        .is_some()
}

fn states_its_receiver(parameter: P<Node>) -> bool {
    parameter
        .name()
        .is_some_and(|name| name.kind() == Kind::Identifier && name.text() == RECEIVER)
}

fn parameters_of(function: P<Node>) -> &'static [P<Node>] {
    let parameters = function.parameters();
    match parameters.split_first() {
        Some((first, rest)) if states_its_receiver(*first) => rest,
        _ => parameters,
    }
}

pub fn parameter_at(function: P<Node>, index: usize) -> Option<P<Node>> {
    let parameters = parameters_of(function);
    parameters
        .get(index)
        .or_else(|| parameters.last().filter(|&&last| is_rest(last)))
        .copied()
}

pub fn position_within(rest: P<Node>, index: usize) -> usize {
    let before = rest
        .parent()
        .map_or(0, |function| parameters_of(function).len() - 1);
    index.saturating_sub(before)
}

fn is_given(property: P<Node>) -> bool {
    matches!(
        property.kind(),
        Kind::PropertyAssignment | Kind::JsxAttribute
    )
}

fn property_holding(value: P<Node>) -> Option<P<Node>> {
    if value.kind() == Kind::MethodDeclaration {
        return Some(value);
    }
    let parent = value.parent()?;
    let held = if parent.kind() == Kind::JsxExpression {
        parent
    } else {
        value
    };
    held.parent()
        .filter(|property| is_given(*property) && property.initializer() == Some(held))
}

fn attributes_around(child: P<Node>) -> Option<P<Node>> {
    let element = child
        .parent()
        .filter(|parent| parent.kind() == Kind::JsxExpression)?
        .parent()
        .filter(|element| element.kind() == Kind::JsxElement)?;
    let opening = element.as_jsx_element().opening_element;
    arguments_of(opening).first().copied()
}

pub fn is_object(node: P<Node>) -> bool {
    matches!(
        node.kind(),
        Kind::ObjectLiteralExpression | Kind::JsxAttributes
    )
}

pub fn object_given(value: P<Node>) -> Option<(P<Node>, Option<Cow<'static, str>>)> {
    if let Some(attributes) = attributes_around(value) {
        return Some((attributes, Some(Cow::Borrowed(CHILDREN))));
    }
    let property = property_holding(value)?;
    let object = property.parent().filter(|&object| is_object(object))?;
    Some((object, property.name().and_then(stated_name_of)))
}

pub fn values_given_in(object: P<Node>) -> Vec<(Cow<'static, str>, P<Node>)> {
    object
        .properties()
        .iter()
        .filter(|&&property| {
            is_given(property) || property.kind() == Kind::ShorthandPropertyAssignment
        })
        .filter_map(|&property| {
            let given = value_given_by(property)?;
            let value = if given.kind() == Kind::JsxExpression {
                given.expression()?
            } else {
                given
            };
            Some((stated_name_of(property.name()?)?, value))
        })
        .collect()
}

pub fn value_given_by(property: P<Node>) -> Option<P<Node>> {
    if property.kind() == Kind::ShorthandPropertyAssignment {
        return property.name();
    }
    property.initializer()
}

pub fn parameters_filled_by(function: P<Node>) -> &'static [P<Node>] {
    if function.kind() != Kind::Constructor {
        return function.type_parameters();
    }
    function
        .parent()
        .map_or(&[], |class| class.type_parameters())
}
