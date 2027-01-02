use std::borrow::Cow;
use std::collections::HashMap;
use std::rc::Rc;

use tsrs_ast::{Kind, Node, Symbol};
use tsrs_core::P;

#[derive(Clone)]
pub enum Step {
    Property(Cow<'static, str>, Option<P<Node>>),
    Element(Option<usize>),
    Argument(usize),
    Parameter(usize),
    Parameters,
    Returned,
}

pub type Bindings = Rc<[(P<Symbol>, Written)]>;

#[derive(Clone)]
pub enum Portion {
    Whole,
    After(usize),
    Key(Cow<'static, str>),
    AnyOf(Rc<[Written]>),
}

#[derive(Clone)]
pub struct Written {
    pub node: P<Node>,
    pub bindings: Bindings,
    pub portion: Portion,
}

fn are_same(left: &[Written], right: &[Written]) -> bool {
    left.len() == right.len()
        && left
            .iter()
            .zip(right)
            .all(|(left, right)| left.is_same_as(right))
}

impl Portion {
    fn is_same_as(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Whole, Self::Whole) => true,
            (Self::After(count), Self::After(other)) => count == other,
            (Self::Key(name), Self::Key(other)) => name == other,
            (Self::AnyOf(held), Self::AnyOf(other)) => are_same(held, other),
            _ => false,
        }
    }
}

pub fn distinct(written: Vec<Written>) -> Vec<Written> {
    let mut kept: Vec<Written> = Vec::with_capacity(written.len());
    let mut places: HashMap<P<Node>, Vec<usize>> = HashMap::new();
    for part in written {
        let same_node = places.entry(part.node).or_default();
        if !same_node.iter().any(|&at| kept[at].is_same_as(&part)) {
            same_node.push(kept.len());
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
            portion: Portion::Whole,
        }
    }

    pub fn is_same_as(&self, other: &Self) -> bool {
        self.node == other.node
            && self.portion.is_same_as(&other.portion)
            && (Rc::ptr_eq(&self.bindings, &other.bindings)
                || self.bindings.len() == other.bindings.len()
                    && self.bindings.iter().zip(other.bindings.iter()).all(
                        |((parameter, given), (other_parameter, other_given))| {
                            parameter == other_parameter && given.is_same_as(other_given)
                        },
                    ))
    }

    pub const fn bound_by(node: P<Node>, bindings: Bindings) -> Self {
        Self {
            node,
            bindings,
            portion: Portion::Whole,
        }
    }

    pub fn any_of(held: Vec<Self>) -> Option<Self> {
        let mut held = distinct(held);
        if held.len() < 2 {
            return held.pop();
        }
        Some(Self {
            node: held[0].node,
            bindings: Rc::clone(&held[0].bindings),
            portion: Portion::AnyOf(Rc::from(held)),
        })
    }

    pub fn after(mut self, count: usize) -> Self {
        self.portion = Portion::After(self.skipped() + count);
        self
    }

    pub const fn skipped(&self) -> usize {
        match self.portion {
            Portion::After(count) => count,
            _ => 0,
        }
    }

    pub fn held(&self) -> Option<&[Self]> {
        match &self.portion {
            Portion::AnyOf(held) => Some(held),
            _ => None,
        }
    }

    pub fn beside(&self, node: P<Node>) -> Self {
        Self {
            node,
            bindings: Rc::clone(&self.bindings),
            portion: Portion::Whole,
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
