use tsrs_ast::{Kind, Node};
use tsrs_core::P;

use super::{is_wrapper, unwrapped, wrapping};

const COLLECTIONS: [&str; 5] = ["Array", "ReadonlyArray", "Set", "ReadonlySet", "Readonly"];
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

pub fn is_set_type(node: P<Node>) -> bool {
    matches!(node.kind(), Kind::UnionType | Kind::TupleType)
}

fn satisfied_type_of(node: P<Node>) -> Option<P<Node>> {
    (node.kind() == Kind::SatisfiesExpression).then(|| node.as_satisfies_expression().type_)
}

fn cast_type_of(node: P<Node>) -> Option<P<Node>> {
    match node.kind() {
        _ if tsrs_ast::is_const_assertion(node) => None,
        Kind::AsExpression => Some(node.as_as_expression().type_),
        Kind::TypeAssertionExpression => Some(node.as_type_assertion().type_),
        _ => None,
    }
}

pub fn collection_types_of(expression: P<Node>) -> Vec<P<Node>> {
    types_within(expression, satisfied_type_of)
}

fn written_types_of(expression: P<Node>) -> Vec<P<Node>> {
    types_within(expression, |node| {
        satisfied_type_of(node).or_else(|| cast_type_of(node))
    })
}

pub fn types_written_on(constant: P<Node>) -> Vec<P<Node>> {
    let asserted = constant
        .initializer()
        .map_or_else(Vec::new, written_types_of);
    constant.type_node().into_iter().chain(asserted).collect()
}

fn types_within(
    expression: P<Node>,
    asserted_type_of: impl Fn(P<Node>) -> Option<P<Node>>,
) -> Vec<P<Node>> {
    let mut found = Vec::new();
    let mut inner = Some(expression);
    while let Some(node) = inner {
        found.extend(asserted_type_of(node));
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

fn held_type_of(collection: P<Node>) -> Option<P<Node>> {
    match collection.kind() {
        Kind::ParenthesizedType => collection.type_node(),
        Kind::ArrayType => Some(collection.as_array_type_node().element_type),
        Kind::TypeOperator => {
            let operator = collection.as_type_operator_node();
            (operator.operator == Kind::ReadonlyKeyword).then_some(operator.type_)
        }
        Kind::TypeReference => match collection.type_arguments() {
            &[held]
                if COLLECTIONS
                    .iter()
                    .any(|name| is_named(collection.as_type_reference_node().type_name, name)) =>
            {
                Some(held)
            }
            _ => None,
        },
        _ => None,
    }
}

pub fn held_type(type_node: P<Node>) -> P<Node> {
    held_type_of(type_node).map_or(type_node, held_type)
}

fn is_absent(type_node: P<Node>) -> bool {
    match type_node.kind() {
        Kind::UndefinedKeyword => true,
        Kind::LiteralType => type_node.as_literal_type_node().literal.kind() == Kind::NullKeyword,
        _ => false,
    }
}

pub fn union_members_of(union: P<Node>) -> &'static [P<Node>] {
    union
        .as_union_type_node()
        .union_or_intersection_type_node_base
        .types
        .nodes()
}

pub fn present_type(type_node: P<Node>) -> P<Node> {
    if type_node.kind() != Kind::UnionType {
        return type_node;
    }
    let members = union_members_of(type_node);
    let mut present = members.iter().copied().filter(|&member| !is_absent(member));
    match (present.next(), present.next()) {
        (Some(only), None) => only,
        _ => type_node,
    }
}

pub fn holding_type(type_node: P<Node>) -> P<Node> {
    type_node
        .parent()
        .filter(|&parent| held_type_of(parent) == Some(type_node))
        .map_or(type_node, holding_type)
}

pub fn choices_of(expression: P<Node>) -> Vec<P<Node>> {
    match expression.kind() {
        Kind::ConditionalExpression => {
            let conditional = expression.as_conditional_expression();
            vec![conditional.when_true, conditional.when_false]
        }
        Kind::BinaryExpression => {
            let binary = expression.as_binary_expression();
            match binary.operator_token.kind() {
                Kind::QuestionQuestionToken | Kind::BarBarToken => {
                    vec![binary.left, binary.right()]
                }
                Kind::AmpersandAmpersandToken => vec![binary.right()],
                _ => Vec::new(),
            }
        }
        _ => Vec::new(),
    }
}
