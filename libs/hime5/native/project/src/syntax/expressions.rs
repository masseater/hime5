use tsrs_ast::{Kind, Node};
use tsrs_core::P;

pub fn without_const_assertions(mut node: P<Node>) -> P<Node> {
    while let Some(parent) = node.parent().filter(|&parent| {
        parent.kind() == Kind::ParenthesizedExpression || tsrs_ast::is_const_assertion(parent)
    }) {
        node = parent;
    }
    node
}

pub fn is_wrapper(node: P<Node>) -> bool {
    matches!(
        node.kind(),
        Kind::AsExpression
            | Kind::ParenthesizedExpression
            | Kind::TypeAssertionExpression
            | Kind::SatisfiesExpression
    )
}

pub fn asserted_type_of(expression: P<Node>) -> Option<P<Node>> {
    match expression.kind() {
        _ if tsrs_ast::is_const_assertion(expression) => None,
        Kind::AsExpression => Some(expression.as_as_expression().type_),
        Kind::TypeAssertionExpression => Some(expression.as_type_assertion().type_),
        Kind::SatisfiesExpression => Some(expression.as_satisfies_expression().type_),
        _ => None,
    }
}

pub fn unwrapped(mut expression: P<Node>) -> P<Node> {
    while is_wrapper(expression) {
        expression = expression
            .expression()
            .expect("a wrapper holds an expression");
    }
    expression
}

pub fn wrapping(mut node: P<Node>) -> P<Node> {
    while let Some(parent) = node.parent().filter(|&parent| is_wrapper(parent)) {
        node = parent;
    }
    node
}

pub fn is_delegating(expression: P<Node>) -> bool {
    expression.as_yield_expression().asterisk_token.is_some()
}

const fn is_assignment(operator: Kind) -> bool {
    matches!(
        operator,
        Kind::EqualsToken
            | Kind::QuestionQuestionEqualsToken
            | Kind::BarBarEqualsToken
            | Kind::AmpersandAmpersandEqualsToken
    )
}

pub fn assigned_by(expression: P<Node>) -> Option<P<Node>> {
    if expression.kind() != Kind::BinaryExpression {
        return None;
    }
    let binary = expression.as_binary_expression();
    is_assignment(binary.operator_token.kind()).then_some(binary.left)
}
