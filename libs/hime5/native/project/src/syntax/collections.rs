use tsrs_ast::{Kind, Node};
use tsrs_core::P;

use super::{unwrapped, wrapping};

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

pub fn collected_list(expression: P<Node>) -> Option<P<Node>> {
    let expression = unwrapped(expression);
    if expression.kind() == Kind::ArrayLiteralExpression {
        return Some(expression);
    }
    collected_by(expression).and_then(collected_list)
}

pub fn collecting(expression: P<Node>) -> P<Node> {
    let outer = wrapping(expression);
    outer
        .parent()
        .filter(|&call| collected_by(call) == Some(outer))
        .map_or(outer, collecting)
}
