use std::rc::Rc;

use tsrs_ast::{Kind, Node, Symbol};
use tsrs_core::P;

use super::Reader;
use super::parts::{Bindings, Written};
use crate::syntax;

pub const fn is_constructor(function: Kind) -> bool {
    matches!(function, Kind::Constructor | Kind::ConstructSignature)
}

fn is_base(node: P<Node>) -> bool {
    node.kind() == Kind::ExpressionWithTypeArguments
}

impl Reader<'_> {
    fn class_named_by(&mut self, written: &Written) -> Option<P<Node>> {
        self.referenced(written.node)?
            .declarations()
            .iter()
            .copied()
            .find(|declaration| declaration.kind() == Kind::ClassDeclaration)
    }

    fn constructed_by(&mut self, call: P<Node>) -> Option<Written> {
        let callee = syntax::callee_of(call)?;
        if callee.kind() == Kind::SuperKeyword {
            return self.written_at(callee).pop();
        }
        Some(Written::new(call))
    }

    fn bound_when_stated(&mut self, class: P<Node>, held: &Written) -> Bindings {
        let is_inferred = !is_base(held.node) && held.arguments().is_empty();
        if is_inferred {
            return Rc::new([]);
        }
        self.bound(class.type_parameters(), held)
    }

    pub fn constructed_types_of(
        &mut self,
        call: P<Node>,
        function: P<Node>,
    ) -> Vec<(P<Symbol>, Written)> {
        let mut passed = Vec::new();
        let mut reached = self.constructed_by(call);
        while let Some(held) = reached {
            let Some(class) = self.class_named_by(&held) else {
                return self.zipped(function.type_parameters(), &held.arguments());
            };
            let bindings = self.bound_when_stated(class, &held);
            if function.parent() == Some(class) {
                return bindings.to_vec();
            }
            if passed.contains(&class) {
                break;
            }
            passed.push(class);
            reached = tsrs_ast::get_class_extends_heritage_element(class)
                .map(|node| Written { node, bindings });
        }
        Vec::new()
    }

    pub fn written_by_new(&mut self, expression: P<Node>) -> Vec<Written> {
        let written = Written::new(expression);
        if !expression.type_arguments().is_empty() {
            return vec![written];
        }
        let Some(class) = self.class_named_by(&written) else {
            return self.written_by_call(expression);
        };
        if class.type_parameters().is_empty() {
            return vec![written];
        }
        let bindings = self.inferred_types_of(expression, class.type_parameters(), None);
        vec![Written {
            node: class,
            bindings: Rc::from(bindings),
        }]
    }
}
