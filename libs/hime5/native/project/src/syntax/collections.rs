use tsrs_ast::{Kind, Node};
use tsrs_core::P;

use super::{is_wrapper, unwrapped, wrapping};

const SET: &str = "Set";
const OBJECT: &str = "Object";
const FREEZE: &str = "freeze";

fn is_named(node: P<Node>, name: &str) -> bool {
    node.kind() == Kind::Identifier && node.text() == name
}

fn is_freeze(callee: P<Node>) -> bool {
    callee.kind() == Kind::PropertyAccessExpression
        && callee.name().is_some_and(|name| is_named(name, FREEZE))
        && callee
            .expression()
            .is_some_and(|object| is_named(object, OBJECT))
}

fn collected_by(call: P<Node>) -> Option<P<Node>> {
    let collects = match call.kind() {
        Kind::NewExpression => |callee| is_named(callee, SET),
        Kind::CallExpression => is_freeze,
        _ => return None,
    };
    match call.arguments() {
        &[argument] if call.expression().is_some_and(collects) => Some(argument),
        _ => None,
    }
}

pub fn collected(expression: P<Node>) -> P<Node> {
    let expression = unwrapped(expression);
    collected_by(expression).map_or(expression, collected)
}

pub fn collecting(expression: P<Node>) -> P<Node> {
    let outer = wrapping(expression);
    outer
        .parent()
        .filter(|&call| collected_by(call) == Some(outer))
        .map_or(outer, collecting)
}

pub fn collection_types_of(expression: P<Node>) -> Vec<P<Node>> {
    let mut found = Vec::new();
    let mut inner = Some(expression);
    while let Some(node) = inner {
        if node.kind() == Kind::SatisfiesExpression {
            found.push(node.as_satisfies_expression().type_);
        }
        inner = if is_wrapper(node) {
            node.expression()
        } else {
            let argument = collected_by(node);
            found.extend(argument.iter().flat_map(|_| node.type_arguments()));
            argument
        };
    }
    found
}
