use std::borrow::Cow;
use std::rc::Rc;

use tsrs_ast::{Kind, Node, Symbol};
use tsrs_core::P;

#[derive(Clone)]
pub enum Step {
    Property(Cow<'static, str>, Option<P<Node>>),
    Element(usize),
    Argument(usize),
    Parameter(usize),
    Parameters,
    Returned,
}

pub type Bindings = Rc<[(P<Symbol>, Written)]>;

#[derive(Clone)]
pub struct Written {
    pub node: P<Node>,
    pub bindings: Bindings,
}

pub fn distinct(written: Vec<Written>) -> Vec<Written> {
    let mut kept: Vec<Written> = Vec::new();
    for part in written {
        if !kept.iter().any(|held| held.is_same_as(&part)) {
            kept.push(part);
        }
    }
    kept
}

impl Written {
    pub fn new(node: P<Node>) -> Self {
        Self {
            node,
            bindings: Rc::new([]),
        }
    }

    fn is_same_as(&self, other: &Self) -> bool {
        self.node == other.node
            && self.bindings.len() == other.bindings.len()
            && self.bindings.iter().zip(other.bindings.iter()).all(
                |((parameter, given), (other_parameter, other_given))| {
                    parameter == other_parameter
                        && given.node == other_given.node
                        && (given.bindings.is_empty() && other_given.bindings.is_empty()
                            || Rc::ptr_eq(&given.bindings, &other_given.bindings))
                },
            )
    }

    pub fn filled_from(&self, outer: &Bindings) -> Self {
        let inner = self
            .bindings
            .iter()
            .map(|(parameter, given)| (*parameter, given.filled_from(outer)));
        Self {
            node: self.node,
            bindings: inner.chain(outer.iter().cloned()).collect(),
        }
    }

    pub fn beside(&self, node: P<Node>) -> Self {
        Self {
            node,
            bindings: Rc::clone(&self.bindings),
        }
    }

    pub fn arguments(&self) -> Vec<Self> {
        if self.node.kind() == Kind::ArrayType {
            return vec![self.beside(self.node.as_array_type_node().element_type)];
        }
        let arguments = match self.node.kind() {
            Kind::TypeReference
            | Kind::NewExpression
            | Kind::JsxOpeningElement
            | Kind::JsxSelfClosingElement
            | Kind::ExpressionWithTypeArguments => self.node.type_arguments(),
            _ => &[],
        };
        arguments
            .iter()
            .map(|&argument| self.beside(argument))
            .collect()
    }
}
