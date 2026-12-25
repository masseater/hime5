use tsrs_ast::{Kind, Node, Symbol};
use tsrs_checker::Type;
use tsrs_core::P;

use crate::reader::Reader;
use crate::syntax;

pub fn annotation_of(declaration: P<Node>) -> Option<P<Node>> {
    matches!(
        declaration.kind(),
        Kind::Parameter
            | Kind::VariableDeclaration
            | Kind::PropertySignature
            | Kind::PropertyDeclaration
    )
    .then(|| declaration.type_node())
    .flatten()
}

fn variable_slot(expression: P<Node>) -> Option<P<Node>> {
    expression.parent().filter(|parent| {
        parent.kind() == Kind::VariableDeclaration && parent.initializer() == Some(expression)
    })
}

fn without_choices(mut node: P<Node>) -> P<Node> {
    while let Some(parent) = node.parent() {
        let chooses = match parent.kind() {
            Kind::ParenthesizedExpression => true,
            Kind::ConditionalExpression => {
                let conditional = parent.as_conditional_expression();
                conditional.when_true == node || conditional.when_false == node
            }
            _ => false,
        };
        if !chooses {
            break;
        }
        node = parent;
    }
    node
}

fn enclosing_function_of(node: P<Node>) -> Option<P<Node>> {
    let mut enclosing = Some(node);
    while let Some(found) = enclosing {
        if matches!(
            found.kind(),
            Kind::FunctionDeclaration
                | Kind::FunctionExpression
                | Kind::ArrowFunction
                | Kind::MethodDeclaration
        ) {
            return Some(found);
        }
        enclosing = found.parent();
    }
    None
}

fn return_annotation_of(expression: P<Node>) -> Option<P<Node>> {
    let outer = without_choices(expression);
    let parent = outer.parent()?;
    match parent.kind() {
        Kind::ArrowFunction if parent.body() == Some(outer) => parent.type_node(),
        Kind::ReturnStatement if parent.expression() == Some(outer) => {
            enclosing_function_of(parent.parent()?)?.type_node()
        }
        _ => None,
    }
}

fn satisfies_annotation_of(expression: P<Node>) -> Option<P<Node>> {
    let outer = without_choices(expression);
    outer
        .parent()
        .filter(|parent| {
            parent.kind() == Kind::SatisfiesExpression && parent.expression() == Some(outer)
        })
        .map(|parent| parent.as_satisfies_expression().type_)
}

const fn is_equality(operator: Kind) -> bool {
    matches!(
        operator,
        Kind::EqualsEqualsEqualsToken
            | Kind::ExclamationEqualsEqualsToken
            | Kind::EqualsEqualsToken
            | Kind::ExclamationEqualsToken
    )
}

pub fn is_value_position(node: P<Node>) -> bool {
    let Some(parent) = node.parent() else {
        return false;
    };
    match parent.kind() {
        Kind::ReturnStatement
        | Kind::ArrayLiteralExpression
        | Kind::ConditionalExpression
        | Kind::ParenthesizedExpression
        | Kind::ArrowFunction
        | Kind::JsxExpression => true,
        Kind::CallExpression | Kind::NewExpression => parent.expression() != Some(node),
        Kind::PropertyAssignment | Kind::VariableDeclaration => parent.initializer() == Some(node),
        Kind::BinaryExpression => {
            let binary = parent.as_binary_expression();
            binary.right() == node
                || (binary.left == node && is_equality(binary.operator_token.kind()))
        }
        Kind::CaseClause | Kind::SatisfiesExpression => parent.expression() == Some(node),
        _ => false,
    }
}

fn comparison_peer_of(expression: P<Node>) -> Option<P<Node>> {
    let parent = expression.parent()?;
    match parent.kind() {
        Kind::BinaryExpression => {
            let binary = parent.as_binary_expression();
            if !is_equality(binary.operator_token.kind()) {
                return None;
            }
            Some(if binary.left == expression {
                binary.right()
            } else {
                binary.left
            })
        }
        Kind::CaseClause if parent.expression() == Some(expression) => {
            let statement = parent.parent()?.parent()?;
            (statement.kind() == Kind::SwitchStatement)
                .then(|| statement.expression())
                .flatten()
        }
        _ => None,
    }
}

impl Reader<'_> {
    fn argument_slot(&mut self, expression: P<Node>) -> Option<P<Node>> {
        let call = expression
            .parent()
            .filter(|&parent| syntax::is_call(parent))?;
        let index = call
            .arguments()
            .iter()
            .position(|&argument| argument == expression)?;
        let declaration = self
            .signature_declaration(call)
            .filter(|&declaration| tsrs_ast::is_function_like(declaration))?;
        declaration.parameters().get(index).copied()
    }

    fn property_slot(&mut self, expression: P<Node>) -> Option<P<Node>> {
        let assignment = expression
            .parent()
            .filter(|parent| parent.kind() == Kind::PropertyAssignment)?;
        let object = assignment
            .parent()
            .filter(|parent| parent.kind() == Kind::ObjectLiteralExpression)?;
        let contextual = self.contextual_type(object)?;
        let name = tsrs_scanner::get_text_of_node(assignment.name()?);
        self.property_of(contextual, &name)?
            .declarations()
            .first()
            .copied()
    }

    pub fn slot_of(&mut self, expression: P<Node>) -> Option<P<Node>> {
        self.argument_slot(expression)
            .or_else(|| self.property_slot(expression))
            .or_else(|| variable_slot(expression))
    }

    fn expression_symbols_of(&mut self, expression: P<Node>, t: P<Type>) -> Vec<P<Symbol>> {
        let mut found: Vec<_> = Self::alias_of(t).into_iter().collect();
        if expression.kind() == Kind::CallExpression {
            let returned = self
                .signature_declaration(expression)
                .filter(|&declaration| tsrs_ast::is_function_like(declaration))
                .and_then(|declaration| declaration.type_node());
            if let Some(annotation) = returned {
                found.extend(self.referenced_symbols(annotation).iter());
            }
        } else if let Some(symbol) = self.symbol_at(expression) {
            for annotation in symbol
                .declarations()
                .iter()
                .filter_map(|&found| annotation_of(found))
            {
                found.extend(self.referenced_symbols(annotation).iter());
            }
        }
        syntax::unique(found)
    }

    fn slot_symbols_of(&mut self, expression: P<Node>) -> Vec<P<Symbol>> {
        let direct = self.slot_of(expression).and_then(annotation_of);
        let annotations = [
            direct,
            satisfies_annotation_of(expression),
            return_annotation_of(expression),
        ];
        let mut found = Vec::new();
        for annotation in annotations.into_iter().flatten() {
            found.extend(self.referenced_symbols(annotation).iter());
        }
        found
    }

    pub fn expected_type_of(&mut self, expression: P<Node>) -> Option<P<Type>> {
        if let Some(peer) = comparison_peer_of(expression) {
            return Some(self.type_at(peer));
        }
        self.contextual_type(expression).or_else(|| {
            satisfies_annotation_of(expression).map(|annotation| self.type_from(annotation))
        })
    }

    pub fn expected_symbols_of(&mut self, expression: P<Node>, t: P<Type>) -> Vec<P<Symbol>> {
        if let Some(peer) = comparison_peer_of(expression) {
            return self.expression_symbols_of(peer, t);
        }
        if self.contextual_type(expression).is_some() {
            let alias = Self::alias_of(t);
            let slots = self.slot_symbols_of(expression);
            return syntax::unique(alias.into_iter().chain(slots));
        }
        satisfies_annotation_of(expression).map_or_else(Vec::new, |annotation| {
            self.referenced_symbols(annotation).to_vec()
        })
    }
}
