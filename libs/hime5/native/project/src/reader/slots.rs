use hime5_facts::unique;
use tsrs_ast::{Kind, ModifierFlags, Node, Symbol};
use tsrs_checker::{Type, TypeFlags};
use tsrs_core::P;

use super::{Reader, Symbols, present_member_of, vocabulary_of};
use crate::syntax::{self, source_file_of};

const MODULE_PREFIX: &str = "\".";

#[derive(Default)]
pub struct Expected {
    pub symbols: Vec<P<Symbol>>,
    pub is_nested: bool,
}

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

fn schema_of(property: P<Node>) -> Option<P<Node>> {
    (property.kind() == Kind::PropertyAssignment)
        .then(|| property.initializer())
        .flatten()
}

const fn is_initialized(kind: Kind) -> bool {
    matches!(
        kind,
        Kind::VariableDeclaration | Kind::Parameter | Kind::PropertyDeclaration
    )
}

fn initialized_slot(expression: P<Node>) -> Option<P<Node>> {
    expression
        .parent()
        .filter(|parent| is_initialized(parent.kind()) && parent.initializer() == Some(expression))
}

pub fn without_choices(mut node: P<Node>) -> P<Node> {
    while let Some(parent) = node.parent() {
        let chooses = match parent.kind() {
            Kind::ParenthesizedExpression => true,
            Kind::AsExpression | Kind::TypeAssertionExpression => {
                tsrs_ast::is_const_assertion(parent)
            }
            Kind::BinaryExpression => {
                parent.as_binary_expression().right() == node
                    && !syntax::choices_of(parent).is_empty()
            }
            _ => syntax::choices_of(parent).contains(&node),
        };
        if !chooses {
            break;
        }
        node = parent;
    }
    node
}

pub fn alternatives_to(expression: P<Node>) -> Vec<P<Node>> {
    let outer = without_choices(expression);
    let mut found = Vec::new();
    let mut inner = expression;
    while inner != outer
        && let Some(parent) = inner.parent()
    {
        found.extend(
            syntax::choices_of(parent)
                .into_iter()
                .filter(|&choice| choice != inner),
        );
        inner = parent;
    }
    found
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

pub fn returning_function_of(outer: P<Node>) -> Option<P<Node>> {
    let parent = outer.parent()?;
    match parent.kind() {
        Kind::ArrowFunction if parent.body() == Some(outer) => Some(parent),
        Kind::ReturnStatement | Kind::YieldExpression if parent.expression() == Some(outer) => {
            enclosing_function_of(parent.parent()?)
        }
        _ => None,
    }
}

pub fn container_of(outer: P<Node>) -> Option<P<Node>> {
    let parent = outer.parent()?;
    match parent.kind() {
        Kind::ArrayLiteralExpression => Some(parent),
        Kind::PropertyAssignment if parent.initializer() == Some(outer) => parent
            .parent()
            .filter(|object| object.kind() == Kind::ObjectLiteralExpression),
        _ => None,
    }
}

pub fn assigned_target_of(outer: P<Node>) -> Option<P<Node>> {
    let parent = outer
        .parent()
        .filter(|parent| parent.kind() == Kind::BinaryExpression)?;
    let binary = parent.as_binary_expression();
    (binary.operator_token.kind() == Kind::EqualsToken && binary.right() == outer)
        .then_some(binary.left)
}

pub fn asserted_annotation_of(expression: P<Node>) -> Option<P<Node>> {
    let outer = without_choices(expression);
    let parent = outer
        .parent()
        .filter(|&parent| syntax::is_wrapper(parent) && !tsrs_ast::is_const_assertion(parent))?;
    match parent.kind() {
        Kind::AsExpression => Some(parent.as_as_expression().type_),
        Kind::TypeAssertionExpression => Some(parent.as_type_assertion().type_),
        Kind::SatisfiesExpression => Some(parent.as_satisfies_expression().type_),
        _ => None,
    }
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
        | Kind::JsxAttribute
        | Kind::JsxExpression
        | Kind::YieldExpression => true,
        Kind::CallExpression | Kind::NewExpression => parent.expression() != Some(node),
        Kind::BindingElement
        | Kind::Parameter
        | Kind::PropertyAssignment
        | Kind::PropertyDeclaration
        | Kind::VariableDeclaration => parent.initializer() == Some(node),
        Kind::BinaryExpression => {
            let binary = parent.as_binary_expression();
            binary.right() == node
                || (binary.left == node && is_equality(binary.operator_token.kind()))
        }
        Kind::CaseClause
        | Kind::SatisfiesExpression
        | Kind::AsExpression
        | Kind::TypeAssertionExpression => parent.expression() == Some(node),
        _ => false,
    }
}

pub fn comparison_peer_of(expression: P<Node>) -> Option<P<Node>> {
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

fn without_module_prefix(name: &str) -> &str {
    if !name.starts_with('"') {
        return name;
    }
    name.split_once(MODULE_PREFIX)
        .map_or(name, |(_, after)| after)
}

fn is_named_container(node: P<Node>) -> bool {
    tsrs_ast::is_function_like(node)
        || matches!(
            node.kind(),
            Kind::InterfaceDeclaration | Kind::ClassDeclaration
        )
}

fn name_text_of(declaration: P<Node>) -> Option<String> {
    tsrs_ast::get_name_of_declaration(declaration).map(tsrs_scanner::get_text_of_node)
}

pub fn describe_slot(slot: P<Node>) -> String {
    let owner = slot
        .parent()
        .filter(|&parent| is_named_container(parent))
        .and_then(name_text_of)
        .map_or_else(String::new, |name| format!(" of {name}"));
    let name = name_text_of(slot).unwrap_or_else(|| "value".to_owned());
    format!(
        "{name}{owner} from {}",
        syntax::package_of(source_file_of(slot))
    )
}

pub fn alias_declaration_of(alias: P<Symbol>) -> Option<P<Node>> {
    alias
        .declarations()
        .iter()
        .copied()
        .find(|declaration| declaration.kind() == Kind::TypeAliasDeclaration)
}

fn is_rest(parameter: P<Node>) -> bool {
    parameter
        .as_parameter_declaration()
        .dot_dot_dot_token()
        .is_some()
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
        let parameters = declaration.parameters();
        parameters
            .get(index)
            .or_else(|| parameters.last().filter(|&&last| is_rest(last)))
            .copied()
    }

    fn attribute_slot(&mut self, expression: P<Node>) -> Option<P<Node>> {
        let held = expression
            .parent()
            .filter(|parent| parent.kind() == Kind::JsxExpression)
            .unwrap_or(expression);
        let attribute = held
            .parent()
            .filter(|parent| parent.kind() == Kind::JsxAttribute)?;
        let contextual = self.contextual_type(attribute.parent()?)?;
        let name = tsrs_scanner::get_text_of_node(attribute.as_jsx_attribute().name);
        self.property_declaration_of(contextual, &name)
    }

    fn destructured_slot(&mut self, expression: P<Node>) -> Option<P<Node>> {
        let element = expression.parent().filter(|parent| {
            parent.kind() == Kind::BindingElement && parent.initializer() == Some(expression)
        })?;
        self.destructured_property_of(element)
    }

    pub fn destructured_property_of(&mut self, element: P<Node>) -> Option<P<Node>> {
        if element.kind() != Kind::BindingElement {
            return None;
        }
        let pattern = element
            .parent()
            .filter(|parent| parent.kind() == Kind::ObjectBindingPattern)?;
        let held = self.type_at(pattern);
        let name = tsrs_scanner::get_text_of_node(element.property_name_or_name()?);
        self.property_declaration_of(held, &name)
    }

    pub fn property_declaration_of(&mut self, t: P<Type>, name: &str) -> Option<P<Node>> {
        let members = if t.is_union() { t.types() } else { &[] };
        self.property_of(t, name)
            .or_else(|| {
                members
                    .iter()
                    .find_map(|&member| self.property_of(member, name))
            })?
            .declarations()
            .first()
            .copied()
    }

    fn property_slot(&mut self, expression: P<Node>) -> Option<P<Node>> {
        let assignment = expression.parent().filter(|parent| {
            matches!(
                parent.kind(),
                Kind::PropertyAssignment | Kind::ShorthandPropertyAssignment
            )
        })?;
        let object = assignment
            .parent()
            .filter(|parent| parent.kind() == Kind::ObjectLiteralExpression)?;
        let contextual = self.contextual_type(object)?;
        let name = tsrs_scanner::get_text_of_node(assignment.name()?);
        self.property_declaration_of(contextual, &name)
    }

    pub fn slot_of(&mut self, expression: P<Node>) -> Option<P<Node>> {
        self.argument_slot(expression)
            .or_else(|| self.property_slot(expression))
            .or_else(|| self.attribute_slot(expression))
            .or_else(|| self.destructured_slot(expression))
            .or_else(|| initialized_slot(expression))
    }

    fn annotated_symbols_of(
        &mut self,
        expression: P<Node>,
        passed: &mut Vec<P<Node>>,
        found: &mut Vec<P<Symbol>>,
    ) {
        let expression = syntax::unwrapped(expression);
        if passed.contains(&expression) {
            return;
        }
        passed.push(expression);
        if expression.kind() == Kind::AwaitExpression {
            if let Some(awaited) = expression.expression() {
                self.annotated_symbols_of(awaited, passed, found);
            }
            return;
        }
        if expression.kind() == Kind::CallExpression {
            let returned = self
                .signature_declaration(expression)
                .filter(|&declaration| tsrs_ast::is_function_like(declaration))
                .and_then(|declaration| declaration.type_node());
            if let Some(annotation) = returned {
                found.extend(self.symbols_named_by(annotation).iter());
            }
            return;
        }
        for choice in syntax::choices_of(expression) {
            self.annotated_symbols_of(choice, passed, found);
        }
        let Some(symbol) = self.symbol_at(expression) else {
            return;
        };
        for &named in symbol.declarations() {
            let declaration = self.destructured_property_of(named).unwrap_or(named);
            if let Some(annotation) = annotation_of(declaration).or_else(|| schema_of(declaration))
            {
                found.extend(self.symbols_named_by(annotation).iter());
            } else if declaration.kind() == Kind::VariableDeclaration
                && let Some(initializer) = declaration.initializer()
            {
                self.annotated_symbols_of(initializer, passed, found);
            }
        }
    }

    fn expression_symbols_of(&mut self, expression: P<Node>, t: P<Type>) -> Vec<P<Symbol>> {
        let mut found: Vec<_> = Self::alias_of(t).into_iter().collect();
        self.annotated_symbols_of(expression, &mut Vec::new(), &mut found);
        unique(found)
    }

    fn slot_symbols_of(&mut self, expression: P<Node>) -> Expected {
        let mut inner = expression;
        let mut outer = without_choices(inner);
        let mut is_nested = false;
        loop {
            let slot = self.slot_of(outer);
            let annotations = [
                slot.and_then(annotation_of),
                asserted_annotation_of(outer),
                returning_function_of(outer).and_then(|function| function.type_node()),
            ];
            let mut found = Vec::new();
            for annotation in annotations.into_iter().flatten() {
                found.extend(self.symbols_named_by(annotation).iter());
            }
            if let Some(target) = assigned_target_of(outer) {
                self.annotated_symbols_of(target, &mut Vec::new(), &mut found);
            }
            if found.is_empty() {
                for alternative in alternatives_to(inner) {
                    self.annotated_symbols_of(alternative, &mut Vec::new(), &mut found);
                }
            }
            match container_of(outer) {
                Some(container) if slot.is_none() && found.is_empty() => {
                    inner = container;
                    outer = without_choices(inner);
                    is_nested = true;
                }
                _ => {
                    return Expected {
                        symbols: found,
                        is_nested,
                    };
                }
            }
        }
    }

    fn awaited_return_type_of(&mut self, expression: P<Node>) -> Option<P<Type>> {
        let outer = without_choices(expression);
        let function = returning_function_of(outer)
            .filter(|function| function.modifier_flags().intersects(ModifierFlags::Async))?;
        let returned = self.type_from(function.type_node()?);
        self.checker
            .get_awaited_type_exported(returned)
            .filter(|&awaited| awaited != returned)
    }

    fn bound_of(&mut self, t: P<Type>) -> Option<P<Type>> {
        let t = present_member_of(t);
        if !t.flags().intersects(TypeFlags::TypeParameter) {
            return None;
        }
        self.checker
            .get_base_constraint_of_type_exported(t)
            .filter(|&bound| vocabulary_of(bound).is_some())
    }

    fn bound_named_by(&mut self, annotation: P<Node>) -> Option<P<Node>> {
        let held = syntax::held_type(syntax::present_type(annotation));
        if held.kind() != Kind::TypeReference {
            return None;
        }
        let parameter = self.symbol_at(held.as_type_reference_node().type_name)?;
        let bound = parameter
            .declarations()
            .iter()
            .find(|declaration| declaration.kind() == Kind::TypeParameter)?
            .as_type_parameter_declaration()
            .constraint?;
        vocabulary_of(self.type_from(bound)).map(|_| bound)
    }

    pub fn bounding(&mut self, annotation: P<Node>) -> P<Node> {
        self.bound_named_by(annotation).unwrap_or(annotation)
    }

    fn bound_of_slot(&mut self, expression: P<Node>) -> Option<P<Type>> {
        let mut outer = without_choices(expression);
        loop {
            if let Some(slot) = self.slot_of(outer) {
                let bound = annotation_of(slot).and_then(|found| self.bound_named_by(found))?;
                return Some(self.type_from(bound));
            }
            outer = without_choices(container_of(outer)?);
        }
    }

    fn symbols_named_by(&mut self, annotation: P<Node>) -> Symbols {
        let annotation = self.bounding(annotation);
        self.referenced_symbols(annotation)
    }

    pub fn expected_type_of(&mut self, expression: P<Node>) -> Option<P<Type>> {
        if let Some(peer) = comparison_peer_of(expression) {
            let t = self.type_at(peer);
            return Some(self.bound_of(t).unwrap_or(t));
        }
        self.bound_of_slot(expression)
            .or_else(|| self.awaited_return_type_of(expression))
            .or_else(|| self.contextual_type(expression))
            .or_else(|| {
                asserted_annotation_of(expression).map(|annotation| self.type_from(annotation))
            })
    }

    pub fn expected_symbols_of(&mut self, expression: P<Node>, t: P<Type>) -> Expected {
        if let Some(peer) = comparison_peer_of(expression) {
            return Expected {
                symbols: self.expression_symbols_of(peer, t),
                is_nested: false,
            };
        }
        if self.contextual_type(expression).is_some() {
            let mut expected = self.slot_symbols_of(expression);
            expected.symbols.extend(Self::alias_of(t));
            return expected;
        }
        asserted_annotation_of(expression).map_or_else(Expected::default, |annotation| Expected {
            symbols: self.referenced_symbols(annotation).to_vec(),
            is_nested: false,
        })
    }

    pub fn alias_target(&mut self, t: P<Type>) -> Option<String> {
        let alias = Self::alias_of(t)?;
        let declaration = alias
            .declarations()
            .iter()
            .copied()
            .find(|&declaration| self.is_external(declaration))?;
        let name = self.checker.get_fully_qualified_name_exported(alias);
        Some(format!(
            "{} from {}",
            without_module_prefix(&name),
            syntax::package_of(source_file_of(declaration))
        ))
    }

    pub fn external_slot_of(&mut self, expression: P<Node>) -> Option<P<Node>> {
        self.slot_of(expression)
            .filter(|&slot| self.is_external(slot))
    }

    pub fn slot_target(&mut self, expression: P<Node>) -> Option<String> {
        let slot = self.external_slot_of(expression)?;
        let t = self.type_at(slot);
        vocabulary_of(t).map(|_| describe_slot(slot))
    }

    pub fn annotation_at(&mut self, expression: P<Node>) -> Option<P<Node>> {
        self.value_symbol_at(expression)?
            .value_declaration()
            .and_then(annotation_of)
    }
}
