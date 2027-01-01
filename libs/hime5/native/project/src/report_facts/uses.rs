use hime5_facts::{SlotKind, Use};
use tsrs_ast::{Kind, Node};
use tsrs_core::P;

use crate::concepts::{Project, ProjectFile};
use crate::reader::Reader;
use crate::syntax::{is_module_const, is_module_type, wrapping};

const LONGEST_EXPRESSION: usize = 120;

fn text_of(node: P<Node>) -> String {
    tsrs_scanner::get_text_of_node(node)
}

fn shortened(text: &str) -> String {
    let words: Vec<&str> = text.split_whitespace().collect();
    let line = words.join(" ");
    match line.char_indices().nth(LONGEST_EXPRESSION) {
        Some((end, _)) => format!("{}…", &line[..end]),
        None => line,
    }
}

const fn arithmetic_slot(operator: Kind) -> Option<SlotKind> {
    match operator {
        Kind::PlusToken | Kind::MinusToken | Kind::PlusEqualsToken | Kind::MinusEqualsToken => {
            Some(SlotKind::BinaryOffset)
        }
        Kind::AsteriskToken
        | Kind::SlashToken
        | Kind::PercentToken
        | Kind::AsteriskAsteriskToken
        | Kind::AsteriskEqualsToken
        | Kind::SlashEqualsToken
        | Kind::PercentEqualsToken => Some(SlotKind::Multiplicative),
        Kind::EqualsEqualsEqualsToken
        | Kind::ExclamationEqualsEqualsToken
        | Kind::EqualsEqualsToken
        | Kind::ExclamationEqualsToken
        | Kind::LessThanToken
        | Kind::LessThanEqualsToken
        | Kind::GreaterThanToken
        | Kind::GreaterThanEqualsToken => Some(SlotKind::Comparison),
        Kind::QuestionQuestionToken
        | Kind::BarBarToken
        | Kind::QuestionQuestionEqualsToken
        | Kind::BarBarEqualsToken => Some(SlotKind::Fallback),
        _ => None,
    }
}

fn is_reference(identifier: P<Node>) -> bool {
    let Some(parent) = identifier.parent() else {
        return false;
    };
    match parent.kind() {
        Kind::ImportSpecifier
        | Kind::ImportClause
        | Kind::NamespaceImport
        | Kind::ExportSpecifier
        | Kind::ExportAssignment
        | Kind::TypeQuery
        | Kind::QualifiedName
        | Kind::TypeReference => false,
        _ => parent.name() != Some(identifier) || parent.kind() == Kind::PropertyAccessExpression,
    }
}

fn referring_expression_of(identifier: P<Node>) -> P<Node> {
    identifier
        .parent()
        .filter(|parent| {
            parent.kind() == Kind::PropertyAccessExpression && parent.name() == Some(identifier)
        })
        .unwrap_or(identifier)
}

fn enclosing_symbol_of(node: P<Node>) -> Option<String> {
    let mut enclosing = node.parent();
    while let Some(found) = enclosing {
        let is_named = tsrs_ast::is_function_like(found)
            || found.kind() == Kind::ClassDeclaration
            || is_module_const(found)
            || is_module_type(found);
        if is_named && let Some(name) = tsrs_ast::get_name_of_declaration(found) {
            return Some(text_of(name));
        }
        enclosing = found.parent();
    }
    None
}

impl Reader<'_> {
    fn slot_around(&mut self, expression: P<Node>) -> (SlotKind, Option<String>) {
        let Some(parent) = expression.parent() else {
            return (SlotKind::Other, None);
        };
        match parent.kind() {
            Kind::ElementAccessExpression if parent.expression() != Some(expression) => {
                (SlotKind::ElementAccess, None)
            }
            Kind::BinaryExpression => {
                let operator = parent.as_binary_expression().operator_token.kind();
                (arithmetic_slot(operator).unwrap_or(SlotKind::Other), None)
            }
            Kind::CaseClause => (SlotKind::Comparison, None),
            Kind::CallExpression | Kind::NewExpression
                if parent.expression() != Some(expression) =>
            {
                let parameter = self
                    .slot_of(expression)
                    .filter(|&slot| !self.is_outside(slot))
                    .and_then(|slot| slot.name());
                (SlotKind::CallArgument, parameter.map(text_of))
            }
            Kind::PropertyAssignment | Kind::ShorthandPropertyAssignment => {
                (SlotKind::PropertyValue, parent.name().map(text_of))
            }
            Kind::VariableDeclaration
            | Kind::Parameter
            | Kind::PropertyDeclaration
            | Kind::BindingElement => (SlotKind::Initializer, parent.name().map(text_of)),
            _ => (SlotKind::Other, None),
        }
    }
}

impl Project<'_> {
    fn use_at(&mut self, identifier: P<Node>) -> Option<Use> {
        let symbol = self.reader.symbol_at(identifier)?;
        let &declaration = symbol
            .declarations()
            .iter()
            .find(|declaration| declaration.kind() == Kind::VariableDeclaration)?;
        let concept = self.reader.concept_id_of(declaration)?;
        self.reader
            .literal_at(declaration.name()?)
            .filter(|value| value.may_coincide())?;
        let expression = wrapping(referring_expression_of(identifier));
        let (slot, label) = self.reader.slot_around(expression);
        Some(Use {
            concept: concept.as_str().into(),
            place: self.place_of(identifier),
            slot,
            label,
            enclosing: enclosing_symbol_of(identifier),
            expression: shortened(&text_of(expression.parent().unwrap_or(expression))),
        })
    }
}

pub fn uses_in(project: &mut Project<'_>, files: &[ProjectFile]) -> Vec<Use> {
    let mut found = Vec::new();
    for file in files.iter().filter(|file| !file.is_test) {
        for &node in &file.nodes.flow_sources {
            if node.kind() == Kind::Identifier && is_reference(node) {
                found.extend(project.use_at(node));
            }
        }
    }
    found
}
