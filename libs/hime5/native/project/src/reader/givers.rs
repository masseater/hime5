use hime5_facts::{Value, is_subset};
use tsrs_ast::{Kind, Node, Symbol, SymbolFlags};
use tsrs_checker::{Type, TypeFlags};
use tsrs_core::P;

use super::slots::{
    alternatives_to, annotation_of, asserted_annotation_of, assigned_target_of, comparison_peer_of,
    container_of, returning_function_of, without_choices,
};
use super::{Reader, literal_union_of};
use crate::syntax::{self, spelled_values_in};

fn receiver_of(call: P<Node>) -> Option<P<Node>> {
    call.expression()
        .filter(|callee| callee.kind() == Kind::PropertyAccessExpression)
        .and_then(|callee| callee.expression())
}

fn looped_list_of(variable: P<Node>) -> Option<P<Node>> {
    let list = variable
        .parent()
        .filter(|list| list.kind() == Kind::VariableDeclarationList)?;
    list.parent()
        .filter(|statement| statement.kind() == Kind::ForOfStatement)
        .map(|statement| statement.as_for_in_or_of_statement().expression)
}

fn is_type_parameter(symbol: P<Symbol>) -> bool {
    symbol.flags().intersects(SymbolFlags::TypeParameter)
}

fn called_parameter_of(slot: P<Node>, callback: P<Node>, parameter: P<Node>) -> Option<P<Node>> {
    let called = annotation_of(slot).filter(|called| called.kind() == Kind::FunctionType)?;
    let index = callback
        .parameters()
        .iter()
        .position(|&found| found == parameter)?;
    called.parameters().get(index).copied()
}

#[derive(Clone, Copy)]
struct Template {
    from_receiver: bool,
    from_arguments: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Source {
    Outside,
    Repository,
    Holder,
}

fn is_key_type(annotation: P<Node>) -> bool {
    annotation.kind() == Kind::TypeOperator
        && annotation.as_type_operator_node().operator == Kind::KeyOfKeyword
}

fn parts_of(annotation: P<Node>) -> Vec<P<Node>> {
    match annotation.kind() {
        Kind::ParenthesizedType => annotation.type_node().into_iter().collect(),
        Kind::ArrayType => vec![annotation.as_array_type_node().element_type],
        Kind::TypeOperator if !is_key_type(annotation) => {
            vec![annotation.as_type_operator_node().type_]
        }
        Kind::UnionType => annotation
            .as_union_type_node()
            .union_or_intersection_type_node_base
            .types
            .nodes()
            .to_vec(),
        Kind::TypeReference => annotation.type_arguments().to_vec(),
        _ => Vec::new(),
    }
}

struct Givers<'run, 'checker> {
    reads_keys: bool,
    reader: &'run mut Reader<'checker>,
    passed: Vec<P<Node>>,
}

impl Givers<'_, '_> {
    fn given_annotation_of(&mut self, declaration: P<Node>) -> Option<P<Node>> {
        let annotation = if tsrs_ast::is_function_like(declaration) {
            declaration.type_node()
        } else {
            annotation_of(declaration)
        };
        annotation.map(|found| self.reader.bounding(found))
    }

    fn template_of(&mut self, declaration: P<Node>) -> Option<Template> {
        let annotation = self.given_annotation_of(declaration)?;
        self.reads_keys |= self.names_keys_of_a_parameter(annotation);
        let named = self.reader.referenced_symbols(annotation);
        let (signed, held): (Vec<_>, Vec<_>) = named
            .iter()
            .filter(|&&symbol| is_type_parameter(symbol))
            .flat_map(|symbol| symbol.declarations())
            .filter_map(|parameter| parameter.parent())
            .partition(|&parent| tsrs_ast::is_function_like(parent));
        let template = Template {
            from_receiver: !held.is_empty(),
            from_arguments: !signed.is_empty(),
        };
        (template.from_receiver || template.from_arguments).then_some(template)
    }

    fn holds_keys(&mut self, annotation: P<Node>, values: &[Value<'static>]) -> bool {
        if is_key_type(annotation) {
            return literal_union_of(self.reader.type_from(annotation))
                .is_some_and(|keys| is_subset(values, &keys));
        }
        parts_of(annotation)
            .into_iter()
            .any(|part| self.holds_keys(part, values))
    }

    fn names_keys_of_a_parameter(&mut self, annotation: P<Node>) -> bool {
        if is_key_type(annotation) {
            return self
                .reader
                .referenced_symbols(annotation)
                .iter()
                .any(|&symbol| is_type_parameter(symbol));
        }
        parts_of(annotation)
            .into_iter()
            .any(|part| self.names_keys_of_a_parameter(part))
    }

    fn declares_keys(&mut self, t: P<Type>, values: P<Type>) -> bool {
        literal_union_of(values).is_some_and(|values| {
            values.iter().all(|value| match value {
                Value::Text(name) => self.reader.property_declaration_of(t, name).is_some(),
                Value::Number(_) => false,
            })
        })
    }

    fn type_gives_keys(&mut self, t: P<Type>, values: P<Type>) -> bool {
        self.reads_keys && self.declares_keys(t, values)
    }

    fn holds_values(&mut self, alias: P<Node>, values: &[Value<'static>]) -> bool {
        let Some(name) = alias.name() else {
            return false;
        };
        let t = self.reader.type_at(name);
        self.reader
            .finite_values_of(t)
            .is_some_and(|held| is_subset(values, &held))
    }

    fn named_source_of(
        &mut self,
        declaration: P<Node>,
        values: &[Value<'static>],
    ) -> Option<Source> {
        if matches!(
            declaration.kind(),
            Kind::SourceFile | Kind::ModuleDeclaration
        ) {
            return None;
        }
        let is_outside = self.reader.is_outside(declaration);
        let is_alias = declaration.kind() == Kind::TypeAliasDeclaration;
        let is_named = is_outside || self.reader.concept_id_of(declaration).is_some();
        if is_alias && is_named && self.holds_values(declaration, values) {
            return Some(Source::Holder);
        }
        if is_outside {
            return (!syntax::is_generic(declaration)).then_some(Source::Outside);
        }
        if is_alias && !is_named {
            return self.source_of(declaration.type_node()?, values);
        }
        Some(Source::Repository)
    }

    fn indexed_property_of(&mut self, annotation: P<Node>) -> Option<P<Node>> {
        if annotation.kind() != Kind::IndexedAccessType {
            return None;
        }
        let access = annotation.as_indexed_access_type_node();
        if access.index_type.kind() != Kind::LiteralType {
            return None;
        }
        let named = access.index_type.as_literal_type_node().literal;
        let Value::Text(name) = syntax::literal_value_at(named)? else {
            return None;
        };
        let held = self.reader.type_from(access.object_type);
        self.reader.property_declaration_of(held, name)
    }

    fn element_gives(&mut self, access: P<Node>, values: P<Type>) -> bool {
        let Some(object) = access.expression() else {
            return false;
        };
        let named = access.as_element_access_expression().argument_expression;
        let held = self.reader.type_at(object);
        let property = match syntax::literal_value_at(named) {
            Some(Value::Text(name)) => self.reader.property_declaration_of(held, name),
            _ => None,
        };
        if let Some(property) = property {
            return self.declaration_gives(property, values);
        }
        self.expression_gives(object, values)
    }

    fn source_of(&mut self, annotation: P<Node>, values: &[Value<'static>]) -> Option<Source> {
        if self.passed.contains(&annotation) {
            return None;
        }
        self.passed.push(annotation);
        if self.holds_keys(annotation, values) {
            return Some(Source::Holder);
        }
        if let Some(indexed) = self.indexed_property_of(annotation) {
            return if self.reader.is_outside(indexed) {
                Some(Source::Outside)
            } else {
                self.source_of(annotation_of(indexed)?, values)
            };
        }
        let spelled = spelled_values_in(annotation);
        if values.iter().any(|value| spelled.contains(value)) {
            return Some(Source::Repository);
        }
        let parts = parts_of(annotation);
        let named = match annotation.kind() {
            Kind::TypeReference if !parts.is_empty() => self
                .reader
                .referenced_symbols(annotation.as_type_reference_node().type_name),
            _ if !parts.is_empty() => Vec::new().into(),
            _ => self.reader.referenced_symbols(annotation),
        };
        let sources: Vec<_> = named
            .iter()
            .flat_map(|symbol| symbol.declarations())
            .map(|&declaration| self.named_source_of(declaration, values))
            .collect();
        parts
            .into_iter()
            .map(|part| self.source_of(part, values))
            .chain(sources)
            .max()
            .flatten()
    }

    fn annotates_outside(&mut self, annotation: P<Node>, values: P<Type>) -> bool {
        literal_union_of(values)
            .and_then(|values| self.source_of(annotation, &values))
            .is_some_and(|source| source != Source::Repository)
    }

    fn call_gives(
        &mut self,
        call: P<Node>,
        given: Option<P<Node>>,
        template: Template,
        values: P<Type>,
    ) -> bool {
        let is_written = call.type_arguments().iter().any(|&written| {
            let t = self.reader.type_from(written);
            self.annotates_outside(written, values) || self.declares_keys(t, values)
        });
        if is_written {
            return true;
        }
        let receiver = receiver_of(call)
            .or_else(|| call.expression())
            .filter(|_| template.from_receiver);
        let arguments = if template.from_arguments {
            call.arguments()
        } else {
            &[]
        };
        receiver
            .into_iter()
            .chain(arguments.iter().copied())
            .filter(|&source| Some(source) != given)
            .any(|source| {
                let t = self.reader.type_at(source);
                self.type_gives_keys(t, values) || self.expression_gives(source, values)
            })
    }

    fn declaration_gives(&mut self, declaration: P<Node>, values: P<Type>) -> bool {
        if self.reader.is_outside(declaration) {
            return self.template_of(declaration).is_none();
        }
        self.given_annotation_of(declaration)
            .is_some_and(|annotation| self.annotates_outside(annotation, values))
    }

    fn fills_declared_keys(&mut self, slot: P<Node>, values: P<Type>) -> bool {
        let Some(keyed) = (slot.kind() == Kind::PropertyAssignment)
            .then(|| slot.initializer())
            .flatten()
        else {
            return false;
        };
        let t = self.reader.type_at(keyed);
        self.declares_keys(t, values)
    }

    fn slot_gives(&mut self, expression: P<Node>, slot: P<Node>, values: P<Type>) -> bool {
        if self.declaration_gives(slot, values) || self.fills_declared_keys(slot, values) {
            return true;
        }
        let call = expression.parent().filter(|&call| syntax::is_call(call));
        self.template_of(slot).is_some_and(|template| {
            call.is_some_and(|call| self.call_gives(call, Some(expression), template, values))
        })
    }

    fn callback_gives(&mut self, parameter: P<Node>, values: P<Type>) -> bool {
        if parameter.type_node().is_some() {
            return false;
        }
        let Some(callback) = parameter.parent() else {
            return false;
        };
        let Some(slot) = self.reader.slot_of(callback) else {
            return false;
        };
        let taken = called_parameter_of(slot, callback, parameter).unwrap_or(slot);
        self.slot_gives(callback, taken, values)
    }

    fn named_gives(&mut self, named: P<Node>, values: P<Type>) -> bool {
        if let Some(property) = self.reader.destructured_property_of(named) {
            return self.declaration_gives(property, values);
        }
        if self.declaration_gives(named, values) {
            return true;
        }
        match named.kind() {
            Kind::Parameter => self.callback_gives(named, values),
            Kind::VariableDeclaration if named.type_node().is_none() => named
                .initializer()
                .or_else(|| looped_list_of(named))
                .is_some_and(|source| self.expression_gives(source, values)),
            Kind::BindingElement => named
                .parent()
                .and_then(|pattern| pattern.parent())
                .is_some_and(|held| self.named_gives(held, values)),
            _ => false,
        }
    }

    fn symbol_gives(&mut self, expression: P<Node>, values: P<Type>) -> bool {
        let Some(symbol) = self.reader.symbol_at(expression) else {
            return false;
        };
        symbol
            .declarations()
            .iter()
            .any(|&named| self.named_gives(named, values))
    }

    fn expression_gives(&mut self, expression: P<Node>, values: P<Type>) -> bool {
        let expression = syntax::unwrapped(expression);
        if self.passed.contains(&expression) {
            return false;
        }
        self.passed.push(expression);
        match expression.kind() {
            Kind::TypeOfExpression => true,
            Kind::ConditionalExpression | Kind::BinaryExpression => syntax::choices_of(expression)
                .into_iter()
                .any(|choice| self.expression_gives(choice, values)),
            Kind::ElementAccessExpression => self.element_gives(expression, values),
            Kind::AwaitExpression | Kind::NonNullExpression => expression
                .expression()
                .is_some_and(|source| self.expression_gives(source, values)),
            Kind::CallExpression | Kind::NewExpression => self
                .reader
                .signature_declaration(expression)
                .is_some_and(|declaration| {
                    self.declaration_gives(declaration, values)
                        || self.template_of(declaration).is_some_and(|template| {
                            self.call_gives(expression, None, template, values)
                        })
                }),
            Kind::PropertyAccessExpression => {
                self.symbol_gives(expression, values)
                    || expression
                        .expression()
                        .is_some_and(|source| self.holds_a_template(expression, source, values))
            }
            _ => self.symbol_gives(expression, values),
        }
    }

    fn holds_a_template(&mut self, access: P<Node>, source: P<Node>, values: P<Type>) -> bool {
        let is_template = self.reader.symbol_at(access).is_some_and(|symbol| {
            symbol
                .declarations()
                .iter()
                .any(|&declaration| self.template_of(declaration).is_some())
        });
        is_template && self.expression_gives(source, values)
    }

    fn place_gives(&mut self, expression: P<Node>, values: P<Type>) -> bool {
        let mut inner = expression;
        loop {
            let outer = without_choices(inner);
            if alternatives_to(inner)
                .into_iter()
                .any(|alternative| self.expression_gives(alternative, values))
            {
                return true;
            }
            let slot = self.reader.slot_of(outer);
            if slot.is_some_and(|slot| self.slot_gives(outer, slot, values)) {
                return true;
            }
            let annotations = [
                asserted_annotation_of(outer),
                returning_function_of(outer).and_then(|function| function.type_node()),
            ];
            if annotations
                .into_iter()
                .flatten()
                .any(|annotation| self.annotates_outside(annotation, values))
            {
                return true;
            }
            if let Some(target) = assigned_target_of(outer) {
                return self.expression_gives(target, values);
            }
            match container_of(outer).filter(|_| slot.is_none()) {
                Some(container) => inner = container,
                None => return false,
            }
        }
    }
}

fn is_named_by_keys(t: P<Type>) -> bool {
    t.is_union()
        && t.as_union_type()
            .origin()
            .is_some_and(|origin| origin.flags().intersects(TypeFlags::Index))
}

impl Reader<'_> {
    pub fn is_given_elsewhere(&mut self, expression: P<Node>, t: P<Type>) -> bool {
        if is_named_by_keys(t) {
            return true;
        }
        let aliases = Self::alias_of(t);
        let is_named_elsewhere =
            aliases
                .iter()
                .flat_map(|alias| alias.declarations())
                .any(|&declaration| {
                    !syntax::is_generic(declaration)
                        && (self.is_outside(declaration)
                            || self.concept_id_of(declaration).is_some())
                });
        if is_named_elsewhere {
            return true;
        }
        let peer = comparison_peer_of(expression);
        let mut givers = Givers {
            reader: self,
            passed: Vec::new(),
            reads_keys: false,
        };
        match peer {
            Some(peer) => givers.expression_gives(peer, t),
            None => givers.place_gives(expression, t),
        }
    }
}
