use hime5_facts::Value;
use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, Node, SourceFile};
use tsrs_core::P;

use super::{end_of, start_of, walk};

const REQUIRE: &str = "require";

fn number_in(node: P<Node>) -> f64 {
    tsrs_core::jsnum::from_string(node.text()).0
}

const fn is_sign(operator: Kind) -> bool {
    matches!(operator, Kind::MinusToken | Kind::PlusToken)
}

pub fn literal_value_at(node: P<Node>) -> Option<Value<'static>> {
    match node.kind() {
        Kind::StringLiteral => Some(Value::Text(node.text())),
        Kind::NoSubstitutionTemplateLiteral => {
            let is_tagged = node
                .parent()
                .is_some_and(|parent| parent.kind() == Kind::TaggedTemplateExpression);
            (!is_tagged).then(|| Value::Text(node.text()))
        }
        Kind::NumericLiteral => {
            let signed = node.parent().is_some_and(|parent| {
                parent.kind() == Kind::PrefixUnaryExpression
                    && is_sign(parent.as_prefix_unary_expression().operator)
            });
            (!signed).then(|| Value::Number(number_in(node)))
        }
        Kind::PrefixUnaryExpression => {
            let prefix = node.as_prefix_unary_expression();
            if prefix.operand.kind() != Kind::NumericLiteral {
                return None;
            }
            match prefix.operator {
                Kind::MinusToken => Some(Value::Number(-number_in(prefix.operand))),
                Kind::PlusToken => Some(Value::Number(number_in(prefix.operand))),
                _ => None,
            }
        }
        _ => None,
    }
}

fn is_index_argument(node: P<Node>) -> bool {
    node.parent().is_some_and(|parent| {
        parent.kind() == Kind::ElementAccessExpression
            && parent.as_element_access_expression().argument_expression == node
    })
}

pub fn spelled_values_in(root: P<Node>) -> FxHashSet<Value<'static>> {
    let mut found = FxHashSet::default();
    let mut add = |node: P<Node>| {
        if let Some(value) = literal_value_at(node).filter(|_| !is_index_argument(node)) {
            found.insert(value);
        }
    };
    add(root);
    walk(root, &mut add);
    found
}

pub fn is_module_specifier(node: P<Node>) -> bool {
    node.parent().is_some_and(|parent| match parent.kind() {
        Kind::ImportDeclaration
        | Kind::ExportDeclaration
        | Kind::ExternalModuleReference
        | Kind::LiteralType => true,
        Kind::CallExpression => parent.expression().is_some_and(|callee| {
            callee.kind() == Kind::ImportKeyword
                || (callee.kind() == Kind::Identifier && callee.text() == REQUIRE)
        }),
        _ => false,
    })
}

#[derive(Default)]
pub struct Spans {
    spans: Vec<(u32, u32)>,
}

impl Spans {
    pub fn add(&mut self, node: P<Node>, file: P<SourceFile>) {
        self.spans.push((start_of(node, file), end_of(node)));
    }

    pub fn contain(&self, node: P<Node>, file: P<SourceFile>) -> bool {
        if self.spans.is_empty() {
            return false;
        }
        let (start, end) = (start_of(node, file), end_of(node));
        self.spans
            .iter()
            .any(|&(from, to)| from <= start && end <= to)
    }
}
