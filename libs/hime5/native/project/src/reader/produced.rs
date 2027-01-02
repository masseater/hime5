use std::rc::Rc;

use tsrs_ast::{FunctionFlags, Kind, Node, Symbol, SymbolFlags};
use tsrs_core::P;

use super::Reader;
use super::parts::{Bindings, Step, Written, distinct};
use crate::syntax;

pub fn is_async(function: P<Node>) -> bool {
    tsrs_ast::get_function_flags(Some(function)).intersects(FunctionFlags::Async)
}

const fn has_body(function: Kind) -> bool {
    matches!(
        function,
        Kind::ArrowFunction
            | Kind::FunctionDeclaration
            | Kind::FunctionExpression
            | Kind::GetAccessor
            | Kind::MethodDeclaration
    )
}

fn returned_expressions_of(function: P<Node>) -> Vec<P<Node>> {
    let is_generator =
        tsrs_ast::get_function_flags(Some(function)).intersects(FunctionFlags::Generator);
    let Some(body) = Some(function)
        .filter(|function| has_body(function.kind()) && !is_generator)
        .and_then(|function| function.body())
    else {
        return Vec::new();
    };
    if body.kind() != Kind::Block {
        return vec![body];
    }
    let mut returned = Vec::new();
    tsrs_ast::for_each_return_statement(body, |statement| {
        returned.extend(statement.expression());
        false
    });
    returned
}

pub fn promises_unwritten(function: P<Node>) -> bool {
    has_body(function.kind()) && function.type_node().is_none() && is_async(function)
}

fn is_in_scope(parameter: P<Symbol>, node: P<Node>) -> bool {
    parameter.declarations().iter().any(|declaration| {
        declaration
            .parent()
            .is_some_and(|scope| syntax::is_within(node, scope))
    })
}

impl Reader<'_> {
    fn filled_within(&mut self, part: &Written, outer: &Bindings) -> Written {
        let inner = part.bindings.iter();
        let mut bindings: Vec<_> = inner
            .map(|(parameter, given)| (*parameter, self.filled_within(given, outer)))
            .collect();
        let reached = outer
            .iter()
            .filter(|(parameter, _)| is_in_scope(*parameter, part.node));
        bindings.extend(reached.cloned());
        self.resolved_type(&Written {
            node: part.node,
            bindings: Rc::from(bindings),
            skipped: part.skipped,
        })
    }

    pub fn written_within(&mut self, holder: &Written, expression: P<Node>) -> Vec<Written> {
        let written = self.written_at(expression);
        if holder.bindings.is_empty() {
            return written;
        }
        let filled = written
            .iter()
            .map(|part| self.filled_within(part, &holder.bindings))
            .collect();
        distinct(filled)
    }

    pub fn returned_within(&mut self, function: &Written) -> Vec<Written> {
        returned_expressions_of(function.node)
            .into_iter()
            .flat_map(|returned| self.written_within(function, returned))
            .collect()
    }

    pub fn returned_from(&mut self, function: &Written) -> Vec<Written> {
        if promises_unwritten(function.node) {
            return vec![function.clone()];
        }
        function.node.type_node().map_or_else(
            || self.returned_within(function),
            |returned| vec![function.beside(returned)],
        )
    }

    fn spread_into(
        &mut self,
        object: &Written,
        spread: P<Node>,
        name: &str,
        step: &Step,
    ) -> (Vec<Written>, bool) {
        let t = self.type_at(spread);
        let Some(property) = self.property_of(t, name) else {
            return (Vec::new(), false);
        };
        let found = self
            .written_within(object, spread)
            .iter()
            .flat_map(|held| self.parts_after(held, step))
            .collect();
        (found, !property.flags().intersects(SymbolFlags::Optional))
    }

    pub fn member_of_object(&mut self, object: &Written, name: &str, step: &Step) -> Vec<Written> {
        let mut found = Vec::new();
        for &property in object.node.properties().iter().rev() {
            if property.kind() == Kind::SpreadAssignment {
                let Some(spread) = property.expression() else {
                    continue;
                };
                let (held, is_certain) = self.spread_into(object, spread, name, step);
                found.extend(held);
                if is_certain {
                    break;
                }
                continue;
            }
            let stated = property.name().and_then(syntax::stated_name_of);
            if stated.is_none_or(|stated| stated != name) {
                continue;
            }
            found.extend(match property.kind() {
                Kind::PropertyAssignment | Kind::ShorthandPropertyAssignment => {
                    syntax::value_given_by(property)
                        .map_or_else(Vec::new, |given| self.written_within(object, given))
                }
                Kind::MethodDeclaration => vec![object.beside(property)],
                Kind::GetAccessor => self.returned_from(&object.beside(property)),
                _ => Vec::new(),
            });
            break;
        }
        found
    }

    fn element_of_value(&mut self, list: &Written, element: P<Node>) -> Vec<Written> {
        if element.kind() != Kind::SpreadElement {
            return self.written_within(list, element);
        }
        let Some(spread) = element.expression() else {
            return Vec::new();
        };
        self.written_within(list, spread)
            .iter()
            .flat_map(|held| self.parts_after(held, &Step::Element(0)))
            .collect()
    }

    pub fn element_of_array(&mut self, list: &Written, index: usize) -> Vec<Written> {
        let index = index + list.skipped;
        let elements = list.node.elements();
        let is_spread = |element: &&P<Node>| element.kind() == Kind::SpreadElement;
        if index > 0
            && !elements
                .iter()
                .take(index)
                .any(|element| is_spread(&element))
        {
            return elements
                .get(index)
                .map_or_else(Vec::new, |&element| self.element_of_value(list, element));
        }
        elements
            .iter()
            .map(|&element| self.element_of_value(list, element))
            .find(|found| !found.is_empty())
            .unwrap_or_default()
    }

    pub fn queried(&mut self, name: P<Node>) -> Vec<Written> {
        if name.kind() != Kind::QualifiedName {
            return self.written_at(name);
        }
        let qualified = name.as_qualified_name();
        let step = Step::Property(qualified.right.text().into(), None);
        self.queried(qualified.left)
            .iter()
            .flat_map(|held| self.parts_after(held, &step))
            .collect()
    }
}
