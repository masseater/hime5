use hime5_facts::{Value, are_nested, is_subset, same_values, unique};
use tsrs_ast::{Kind, Node, Symbol, SymbolFlags};
use tsrs_checker::Type;
use tsrs_core::P;

use super::Reader;
use super::parts::Written;
use super::places::is_default;
use super::slots::{
    alias_declaration_of, annotation_of, asserted_annotation_of, assigned_target_of, calling,
    comparison_peer_of, container_of, returning_function_of, without_choices,
};
use super::values::{literal_union_of, literal_value_of, literals_of};
use crate::syntax;

type Place = [Value<'static>];

fn alternatives_to(mut expression: P<Node>) -> Vec<P<Node>> {
    let outer = without_choices(expression);
    let mut found = Vec::new();
    while expression != outer
        && let Some(parent) = expression.parent()
    {
        let choices = syntax::choices_of(parent).into_iter();
        found.extend(choices.filter(|&choice| choice != expression));
        expression = parent;
    }
    found
}

fn sources_of(call: P<Node>) -> Vec<P<Node>> {
    let arguments = syntax::arguments_of(call);
    let callee = syntax::callee_of(call).and_then(|callee| match callee.kind() {
        Kind::PropertyAccessExpression => callee.expression(),
        Kind::Identifier | Kind::CallExpression => Some(callee),
        _ => None,
    });
    callee
        .into_iter()
        .chain(arguments.iter().copied())
        .collect()
}

fn is_function_type(type_node: P<Node>) -> bool {
    matches!(type_node.kind(), Kind::FunctionType | Kind::ConstructorType)
}

fn is_predicate(parameter: P<Node>) -> bool {
    parameter
        .type_node()
        .filter(|&annotation| is_function_type(annotation))
        .and_then(|annotation| annotation.type_node())
        .is_some_and(|returned| returned.kind() == Kind::TypePredicate)
}

fn call_given(mut held: P<Node>) -> Option<P<Node>> {
    loop {
        if let Some(call) = calling(held) {
            return Some(call);
        }
        held = without_choices(container_of(held)?);
    }
}

#[derive(Default)]
pub struct Paths {
    steps: Vec<(Option<P<Node>>, P<Node>)>,
}

impl Paths {
    pub fn after(&self, constant: Option<P<Node>>) -> impl Iterator<Item = P<Node>> {
        self.steps
            .iter()
            .filter(move |(before, _)| *before == constant)
            .map(|&(_, reached)| reached)
    }
}

#[derive(Default)]
struct Trace {
    passed: Vec<P<Node>>,
    within: Option<P<Node>>,
    found: usize,
    paths: Paths,
}

impl Trace {
    fn enters(&mut self, node: P<Node>) -> bool {
        let is_new = !self.passed.contains(&node);
        if is_new {
            self.passed.push(node);
        }
        is_new
    }

    fn reaches(&mut self, constant: P<Node>) {
        self.paths.steps.push((self.within, constant));
        self.found += 1;
    }
}

fn parts_of(node: P<Node>) -> Vec<P<Node>> {
    let mut parts = Vec::new();
    node.for_each_child_static(&mut |part| {
        parts.push(part);
        false
    });
    parts
}

fn built_from(declaration: P<Node>) -> Option<P<Node>> {
    (declaration.kind() == Kind::VariableDeclaration)
        .then(|| declaration.initializer())
        .flatten()
}

impl Reader<'_> {
    fn values_taken_by(&mut self, t: P<Type>) -> Vec<Value<'static>> {
        literals_of(self.bound_of(t).unwrap_or(t))
    }

    fn values_held_by(&mut self, t: P<Type>) -> Vec<Value<'static>> {
        if let Some(values) = self.finite_values_of(t) {
            return values.to_vec();
        }
        if !self.has_own_shape(t) {
            return Vec::new();
        }
        let mut held = Vec::new();
        for &property in self.properties_of(t) {
            let given = self.type_of(property);
            let values = self.values_taken_by(given);
            if values.is_empty() {
                return values;
            }
            held.extend(values);
        }
        unique(held)
    }

    fn values_named_by(&mut self, type_node: P<Node>) -> Vec<Value<'static>> {
        let t = self.type_from(type_node);
        if type_node.kind() == Kind::TypeQuery {
            self.values_held_by(t)
        } else {
            self.values_taken_by(t)
        }
    }

    fn aliased_type_of(&mut self, type_node: P<Node>) -> Option<P<Node>> {
        if type_node.kind() != Kind::TypeReference {
            return None;
        }
        self.symbol_at(type_node.as_type_reference_node().type_name)
            .and_then(alias_declaration_of)?
            .type_node()
    }

    fn trace_type(&mut self, type_node: P<Node>, place: &Place, trace: &mut Trace) -> bool {
        if tsrs_ast::is_type_node(type_node) {
            let values = self.values_named_by(type_node);
            if same_values(&values, place) {
                self.trace_matched(type_node, &values, trace);
                return true;
            }
            if let Some(aliased) = self.aliased_type_of(type_node)
                && trace.enters(aliased)
                && self.trace_type(aliased, place, trace)
            {
                return true;
            }
        }
        let mut is_found = false;
        match type_node.kind() {
            Kind::TypeQuery if !self.values_named_by(type_node).is_empty() => {}
            Kind::TypeQuery => {
                let named = type_node.as_type_query_node().expr_name;
                is_found = trace.enters(named) && self.trace_queried(named, place, trace);
            }
            Kind::FunctionType | Kind::ConstructorType => {
                is_found = type_node
                    .type_node()
                    .is_some_and(|returned| self.trace_type(returned, place, trace));
                if !is_found {
                    for given in type_node.parameters() {
                        is_found |= self.trace_type(*given, place, trace);
                    }
                }
            }
            _ => {
                for part in parts_of(type_node) {
                    is_found |= self.trace_type(part, place, trace);
                }
            }
        }
        is_found
    }

    fn trace_queried(&mut self, name: P<Node>, place: &Place, trace: &mut Trace) -> bool {
        let before = trace.found;
        let declarations = self
            .symbol_at(name)
            .map_or(&[][..], |symbol| symbol.declarations());
        for &declaration in declarations {
            self.trace_declaration(declaration, place, trace);
        }
        if trace.found == before {
            let held = match name.kind() {
                Kind::QualifiedName => Some(name.as_qualified_name().left),
                _ => None,
            };
            if let Some(held) = held {
                self.trace_queried(held, place, trace);
            } else {
                for built in declarations.iter().filter_map(|&built| built_from(built)) {
                    self.trace_contents(built, trace);
                }
            }
        }
        trace.found > before
    }

    fn trace_part(&mut self, part: P<Node>, place: &Place, trace: &mut Trace) {
        if !tsrs_ast::is_type_node(part) {
            for inner in parts_of(part) {
                self.trace_part(inner, place, trace);
            }
            return;
        }
        let values = self.values_named_by(part);
        if values.is_empty() {
            self.trace_type(part, place, trace);
        } else if are_nested(&values, place) {
            self.trace_matched(part, &values, trace);
        }
    }

    fn members_holding(&mut self, union: P<Node>, place: &Place) -> Vec<P<Node>> {
        let members = syntax::union_members_of(union);
        let mut held = Vec::new();
        let mut holding = Vec::new();
        for &member in members {
            let values = self.values_named_by(member);
            if !values.is_empty() {
                held.extend(values);
                holding.push(member);
            }
        }
        if is_subset(place, &held) {
            holding
        } else {
            members.to_vec()
        }
    }

    fn trace_matched(&mut self, type_node: P<Node>, values: &Place, trace: &mut Trace) {
        trace.found += 1;
        match type_node.kind() {
            Kind::TypeQuery => {
                let named = type_node.as_type_query_node().expr_name;
                let parts = if named.kind() == Kind::QualifiedName {
                    self.queried(named)
                } else {
                    Vec::new()
                };
                if !self.trace_written(&parts, values, trace) {
                    self.trace_entity(named, values, trace);
                }
            }
            Kind::TypeOperator => {
                let operand = type_node.as_type_operator_node().type_;
                if operand.kind() == Kind::TypeQuery {
                    self.trace_matched(operand, values, trace);
                } else {
                    self.trace_part(operand, values, trace);
                }
            }
            Kind::IndexedAccessType => self.trace_indexed(type_node, values, trace),
            Kind::UnionType => {
                for member in self.members_holding(type_node, values) {
                    self.trace_part(member, values, trace);
                }
            }
            Kind::TypeReference => {
                if let Some(aliased) = self.aliased_type_of(type_node)
                    && trace.enters(aliased)
                {
                    self.trace_part(aliased, values, trace);
                }
                for &given in type_node.type_arguments() {
                    self.trace_part(given, values, trace);
                }
            }
            _ => {
                for part in parts_of(type_node) {
                    self.trace_part(part, values, trace);
                }
            }
        }
    }

    fn trace_indexed(&mut self, type_node: P<Node>, values: &Place, trace: &mut Trace) {
        let before = trace.paths.steps.len();
        let parts = self.accessed_by(&Written::new(type_node));
        if self.trace_written(&parts, values, trace) && trace.paths.steps.len() > before {
            return;
        }
        let access = type_node.as_indexed_access_type_node();
        let held = self.type_from(access.object_type);
        let index = self.type_from(access.index_type);
        let property = match literal_value_of(index) {
            Some(Value::Text(name)) => self.property_of(held, name),
            _ => None,
        };
        let declarations = property.map_or(&[][..], |property| property.declarations());
        let mut is_open = false;
        for &declaration in declarations {
            is_open |=
                self.trace_declaration(declaration, values, trace) || self.is_outside(declaration);
        }
        let is_queried = syntax::held_type(access.object_type).kind() == Kind::TypeQuery;
        if declarations.is_empty() || is_open && is_queried {
            self.trace_part(access.object_type, values, trace);
        }
    }

    fn trace_entity(&mut self, name: P<Node>, values: &Place, trace: &mut Trace) {
        let Some(symbol) = self.symbol_at(name) else {
            return;
        };
        let mut is_open = symbol.declarations().is_empty();
        for &declaration in symbol.declarations() {
            if declaration.kind() == Kind::VariableDeclaration {
                self.trace_constant(declaration, values, trace);
            } else {
                is_open |= self.trace_declaration(declaration, values, trace)
                    || self.is_outside(declaration);
            }
        }
        if is_open && name.kind() == Kind::QualifiedName {
            self.trace_entity(name.as_qualified_name().left, values, trace);
        }
    }

    fn trace_constant(&mut self, constant: P<Node>, values: &Place, trace: &mut Trace) {
        trace.reaches(constant);
        let file = syntax::source_file_of(constant);
        if !trace.enters(constant) || (file.is_declaration_file() && !self.is_marked(file)) {
            return;
        }
        let before = trace.within.replace(constant);
        if !self.trace_annotated(constant, values, trace)
            && let Some(initializer) = constant.initializer()
        {
            if !self.is_computed_by_function(initializer) {
                self.trace_contents(initializer, trace);
            }
            self.trace_expression(initializer, Some(values), trace);
        }
        trace.within = before;
    }

    fn trace_annotated(&mut self, constant: P<Node>, values: &Place, trace: &mut Trace) -> bool {
        let Some(annotation) = constant.type_node() else {
            return false;
        };
        if self.trace_type(annotation, values, trace) {
            return true;
        }
        let t = self.type_from(annotation);
        let held = self.values_held_by(t);
        !held.is_empty() && self.trace_type(annotation, &held, trace)
    }

    fn trace_contents(&mut self, node: P<Node>, trace: &mut Trace) {
        if tsrs_ast::is_type_node(node) || tsrs_ast::is_function_like(node) {
            return;
        }
        let t = match node.kind() {
            Kind::AsExpression | Kind::TypeAssertionExpression | Kind::Identifier => {
                self.type_at(node)
            }
            Kind::PropertyAccessExpression => {
                let t = self.type_at(node);
                let given = self
                    .symbol_at(node)
                    .filter(|_| literal_value_of(t).is_none())
                    .and_then(|symbol| symbol.value_declaration())
                    .filter(|given| given.kind() == Kind::PropertyAssignment)
                    .and_then(|given| given.initializer());
                if let Some(next) = given.or_else(|| node.expression()) {
                    self.trace_contents(next, trace);
                }
                return;
            }
            _ => {
                for part in parts_of(node) {
                    self.trace_contents(part, trace);
                }
                return;
            }
        };
        if let Some(asserted) = syntax::asserted_type_of(node) {
            let held = self.values_held_by(t);
            self.trace_part(asserted, &held, trace);
        } else if node.kind() != Kind::Identifier {
            self.trace_contents(syntax::unwrapped(node), trace);
        } else if let Some(constant) = self
            .value_symbol_at(node)
            .and_then(|symbol| symbol.value_declaration())
            .filter(|declaration| declaration.kind() == Kind::VariableDeclaration)
        {
            let held = self.values_held_by(t);
            self.trace_constant(constant, &held, trace);
        }
    }

    fn trace_symbol(&mut self, symbol: P<Symbol>, trace: &mut Trace) {
        for &declaration in symbol.declarations() {
            match declaration.kind() {
                Kind::VariableDeclaration => {
                    let t = self.type_of(symbol);
                    let held = self.values_held_by(t);
                    self.trace_constant(declaration, &held, trace);
                }
                Kind::TypeAliasDeclaration => {
                    let t = self.declared_type(symbol);
                    let given = self.values_taken_by(t);
                    if let Some(aliased) = declaration.type_node()
                        && !given.is_empty()
                        && trace.enters(aliased)
                    {
                        self.trace_matched(aliased, &given, trace);
                    }
                }
                _ => {}
            }
        }
    }

    fn trace_annotation(&mut self, annotation: P<Node>, place: &Place, trace: &mut Trace) -> bool {
        let annotation = self.bounding(annotation);
        !self.trace_type(annotation, place, trace) && self.is_open(annotation)
    }

    fn trace_written(&mut self, parts: &[Written], place: &Place, trace: &mut Trace) -> bool {
        let mut exact = Vec::new();
        let mut nested = Vec::new();
        for part in parts {
            let whole = self.resolved_type(part);
            let mut named = self.leaves_of(&whole);
            if whole.held().is_none() {
                named.insert(0, whole);
            }
            for written in named {
                let node = self.bounding(written.node);
                let values = self.values_named_by(node);
                if same_values(&values, place) {
                    exact.push(node);
                    break;
                }
                if !values.is_empty() && are_nested(&values, place) {
                    nested.push(node);
                }
            }
        }
        let chosen = if exact.is_empty() { nested } else { exact };
        for &node in &chosen {
            self.trace_part(node, place, trace);
        }
        !chosen.is_empty()
    }

    fn parameters_filled_at(&mut self, value: P<Node>) -> Vec<P<Symbol>> {
        let Some(annotation) = self.slot_of(value).and_then(annotation_of) else {
            return Vec::new();
        };
        let named = self.referenced_symbols(annotation);
        named
            .iter()
            .copied()
            .filter(|symbol| symbol.flags().intersects(SymbolFlags::TypeParameter))
            .collect()
    }

    fn add_sources_within(
        &mut self,
        source: P<Node>,
        given: Option<P<Node>>,
        found: &mut Vec<P<Node>>,
    ) {
        let holds_given = |held| given.is_some_and(|given| syntax::is_within(given, held));
        if !syntax::is_object(source) {
            if !holds_given(source) {
                found.push(source);
            }
            return;
        }
        let values = syntax::values_given_in(source);
        let holder = values.iter().find(|(_, held)| holds_given(*held));
        let filled = holder.map(|&(_, held)| (held, self.parameters_filled_at(held)));
        for &(_, held) in &values {
            let is_related = filled.as_ref().is_none_or(|(holder, filled)| {
                held == *holder
                    || self
                        .parameters_filled_at(held)
                        .iter()
                        .any(|parameter| filled.contains(parameter))
            });
            if is_related {
                self.add_sources_within(held, given, found);
            }
        }
    }

    fn sources_besides(&mut self, call: P<Node>, given: Option<P<Node>>) -> Vec<P<Node>> {
        let mut found = Vec::new();
        for source in sources_of(call) {
            self.add_sources_within(source, given, &mut found);
        }
        found
    }

    fn trace_call(
        &mut self,
        call: P<Node>,
        given: Option<P<Node>>,
        place: &Place,
        trace: &mut Trace,
    ) {
        for &written in call.type_arguments() {
            self.trace_annotation(written, place, trace);
        }
        for source in self.sources_besides(call, given) {
            self.trace_expression(source, Some(place), trace);
        }
    }

    fn trace_narrowing(&mut self, call: P<Node>, trace: &mut Trace) {
        for source in sources_of(call) {
            let t = self.type_at(source);
            if let Some(held) = self.finite_values_of(t) {
                self.trace_expression(source, Some(&held), trace);
            }
        }
    }

    fn trace_returned(&mut self, call: P<Node>, place: &Place, trace: &mut Trace) {
        let Some(declaration) = self
            .signature_declaration(call)
            .filter(|&declaration| tsrs_ast::is_function_like(declaration))
        else {
            return;
        };
        let is_open = declaration
            .type_node()
            .is_some_and(|returned| self.trace_annotation(returned, place, trace));
        if !is_open {
            return;
        }
        if declaration.parameters().iter().copied().any(is_predicate) {
            self.trace_narrowing(call, trace);
        }
        self.trace_call(call, None, place, trace);
    }

    fn trace_parameter(&mut self, parameter: P<Node>, place: &Place, trace: &mut Trace) {
        let Some(callback) = parameter.parent() else {
            return;
        };
        let outer = without_choices(callback);
        let index = callback
            .parameters()
            .iter()
            .position(|&declared| declared == parameter);
        let declared = self
            .contextual_function_of(outer)
            .zip(index)
            .and_then(|(function, index)| function.parameters().get(index)?.type_node());
        let written = self.written_at_declaration(parameter);
        if self.trace_written(&written, place, trace) {
            return;
        }
        let is_open = declared.is_none_or(|declared| self.trace_annotation(declared, place, trace));
        if is_open && let Some(call) = call_given(outer) {
            self.trace_call(call, Some(outer), place, trace);
        }
    }

    fn trace_held(&mut self, element: P<Node>, place: &Place, trace: &mut Trace) {
        if let Some(held) = element.parent().and_then(|pattern| pattern.parent()) {
            self.trace_declaration(held, place, trace);
        }
    }

    fn trace_field(&mut self, initializer: P<Node>, place: &Place, trace: &mut Trace) {
        let before = trace.found;
        self.trace_expression(initializer, Some(place), trace);
        if trace.found == before && !self.is_computed_by_function(initializer) {
            self.trace_contents(initializer, trace);
        }
    }

    fn trace_declaration(&mut self, named: P<Node>, place: &Place, trace: &mut Trace) -> bool {
        let declaration = self.destructured_property_of(named).unwrap_or(named);
        if let Some(annotation) = annotation_of(declaration) {
            let is_open = self.trace_annotation(annotation, place, trace);
            if is_open && named.kind() == Kind::BindingElement {
                self.trace_held(named, place, trace);
            }
            return is_open;
        }
        match declaration.kind() {
            Kind::PropertyAssignment | Kind::ShorthandPropertyAssignment => {
                if let Some(given) = syntax::value_given_by(declaration) {
                    self.trace_field(given, place, trace);
                }
            }
            Kind::VariableDeclaration => {
                let source = declaration
                    .initializer()
                    .or_else(|| syntax::looped_list_of(named));
                if let Some(source) = source {
                    self.trace_expression(source, Some(place), trace);
                }
            }
            Kind::BindingElement => self.trace_held(declaration, place, trace),
            Kind::Parameter => self.trace_parameter(declaration, place, trace),
            _ => {}
        }
        false
    }

    fn declared_values_at(&mut self, expression: P<Node>) -> Vec<Value<'static>> {
        let declared = match expression.kind() {
            Kind::Identifier | Kind::PropertyAccessExpression => self.value_symbol_at(expression),
            _ => None,
        };
        let t = match declared {
            Some(symbol) => self.type_of(symbol),
            None => self.type_at(expression),
        };
        self.values_taken_by(t)
    }

    fn is_read_from_within(&mut self, expression: P<Node>) -> bool {
        match expression.kind() {
            Kind::AwaitExpression
            | Kind::CallExpression
            | Kind::ElementAccessExpression
            | Kind::PropertyAccessExpression
            | Kind::TaggedTemplateExpression
            | Kind::YieldExpression => true,
            Kind::Identifier => self
                .value_symbol_at(expression)
                .and_then(|symbol| symbol.value_declaration())
                .is_some_and(|declaration| {
                    declaration.kind() == Kind::BindingElement
                        || declaration.type_node().is_none()
                            && syntax::looped_list_of(declaration).is_some()
                }),
            _ => syntax::assigned_by(expression).is_some(),
        }
    }

    fn written_as_typed(&mut self, expression: P<Node>) -> Vec<Written> {
        let written = self.written_at(expression);
        let t = self.type_at(expression);
        let typed: Vec<_> = written
            .iter()
            .filter(|part| self.type_written(part) == t)
            .cloned()
            .collect();
        if typed.is_empty() { written } else { typed }
    }

    fn trace_expression(&mut self, expression: P<Node>, place: Option<&Place>, trace: &mut Trace) {
        if !trace.enters(expression) {
            return;
        }
        for choice in syntax::choices_of(expression) {
            self.trace_expression(choice, place, trace);
        }
        let own = place.map_or_else(|| self.declared_values_at(expression), <[_]>::to_vec);
        if own.is_empty() {
            return;
        }
        if let Some(asserted) = syntax::asserted_type_of(expression) {
            self.trace_annotation(asserted, &own, trace);
            if expression.kind() != Kind::SatisfiesExpression {
                return;
            }
        }
        if self.is_read_from_within(expression) {
            let written = self.written_as_typed(expression);
            if self.trace_written(&written, &own, trace) {
                return;
            }
        }
        match expression.kind() {
            Kind::YieldExpression if !syntax::is_delegating(expression) => {}
            Kind::AwaitExpression | Kind::YieldExpression => {
                self.trace_source(expression, Some(&own), trace);
            }
            Kind::NonNullExpression
            | Kind::ParenthesizedExpression
            | Kind::SatisfiesExpression
            | Kind::AsExpression
            | Kind::TypeAssertionExpression => self.trace_source(expression, place, trace),
            Kind::NewExpression => self.trace_call(expression, None, &own, trace),
            Kind::CallExpression if self.is_schema_of(expression, &own) => {
                self.trace_contents(expression, trace);
            }
            Kind::CallExpression | Kind::TaggedTemplateExpression => {
                self.trace_returned(expression, &own, trace);
            }
            Kind::ArrowFunction | Kind::FunctionExpression => {
                self.trace_body(expression, &own, trace);
            }
            Kind::ElementAccessExpression if self.symbol_at(expression).is_none() => {
                self.trace_source(expression, Some(&own), trace);
            }
            _ if let Some(target) = syntax::assigned_by(expression) => {
                let before = trace.found;
                self.trace_expression(target, Some(&own), trace);
                if trace.found == before {
                    let given = expression.as_binary_expression().right();
                    self.trace_expression(given, Some(&own), trace);
                }
            }
            _ if place.is_none()
                && let Some(source) = self.copied_value_of(expression) =>
            {
                self.trace_expression(source, None, trace);
            }
            _ => self.trace_name(expression, &own, trace),
        }
    }

    fn trace_source(&mut self, expression: P<Node>, place: Option<&Place>, trace: &mut Trace) {
        if let Some(source) = expression.expression() {
            self.trace_expression(source, place, trace);
        }
    }

    fn checks(&mut self, t: P<Type>, place: &Place) -> bool {
        self.schema_type_of(t)
            .and_then(literal_union_of)
            .is_some_and(|values| same_values(&values, place))
    }

    fn is_schema_of(&mut self, expression: P<Node>, place: &Place) -> bool {
        let t = self.type_at(expression);
        self.checks(t, place)
    }

    fn trace_body(&mut self, function: P<Node>, place: &Place, trace: &mut Trace) {
        if let Some(returned) = function.type_node() {
            self.trace_annotation(returned, place, trace);
        } else if let Some(body) = function.body().filter(|body| body.kind() != Kind::Block) {
            self.trace_expression(body, Some(place), trace);
        }
    }

    fn copied_value_of(&mut self, name: P<Node>) -> Option<P<Node>> {
        let declaration = self.value_symbol_at(name)?.value_declaration()?;
        let is_copy = declaration.kind() == Kind::VariableDeclaration
            && declaration.type_node().is_none()
            && declaration.name()?.kind() == Kind::Identifier;
        is_copy.then(|| declaration.initializer()).flatten()
    }

    fn is_computed_by_function(&mut self, initializer: P<Node>) -> bool {
        let mut is_computed = false;
        syntax::walk_from(initializer, &mut |node| {
            is_computed |= tsrs_ast::is_function_like(node);
        });
        is_computed
            || self.referenced_symbols(initializer).iter().any(|symbol| {
                symbol.declarations().iter().any(|&declaration| {
                    !self.is_outside(declaration) && syntax::declares_a_function(declaration)
                })
            })
    }

    fn trace_name(&mut self, expression: P<Node>, place: &Place, trace: &mut Trace) {
        let Some(symbol) = self.value_symbol_at(expression) else {
            return;
        };
        let constant = symbol
            .value_declaration()
            .filter(|declaration| declaration.kind() == Kind::VariableDeclaration);
        if let Some(constant) = constant {
            let t = self.type_of(symbol);
            if literal_union_of(t).is_none() && same_values(&self.values_held_by(t), place) {
                self.trace_constant(constant, place, trace);
                return;
            }
        }
        let before = trace.found;
        for &named in symbol.declarations() {
            self.trace_declaration(named, place, trace);
        }
        if trace.found == before && expression.kind() == Kind::PropertyAccessExpression {
            self.trace_source(expression, Some(place), trace);
        }
    }

    fn is_stated_at(&mut self, outer: P<Node>, place: &Place) -> bool {
        self.slot_of(outer)
            .and_then(annotation_of)
            .is_some_and(|annotation| {
                !self.is_open(annotation) && same_values(&self.values_named_by(annotation), place)
            })
    }

    fn trace_place(&mut self, expression: P<Node>, place: &Place, trace: &mut Trace) -> bool {
        if self.is_stated_at(without_choices(expression), place) {
            return false;
        }
        let places = self.places_of(expression);
        if !self.trace_written(&places.parts, place, trace) {
            return false;
        }
        for source in alternatives_to(expression) {
            self.trace_expression(source, Some(place), trace);
        }
        true
    }

    fn trace_slot(&mut self, expression: P<Node>, place: &Place, trace: &mut Trace) {
        if self.trace_place(expression, place, trace) {
            return;
        }
        let mut inner = expression;
        loop {
            let outer = without_choices(inner);
            let slot = self.slot_of(outer);
            let annotations = [
                slot.and_then(annotation_of),
                asserted_annotation_of(outer),
                returning_function_of(outer).and_then(|function| function.type_node()),
            ];
            let mut handed = None;
            for annotation in annotations.into_iter().flatten() {
                if self.trace_annotation(annotation, place, trace)
                    && let Some(call) = calling(outer)
                {
                    self.trace_call(call, Some(expression), place, trace);
                    handed = Some(call);
                }
            }
            let checked = slot
                .filter(|slot| slot.kind() == Kind::PropertyAssignment)
                .and_then(|slot| slot.initializer());
            let others = checked
                .into_iter()
                .chain(assigned_target_of(outer))
                .chain(alternatives_to(inner));
            for source in others {
                self.trace_expression(source, Some(place), trace);
            }
            let returning =
                returning_function_of(outer).filter(|function| function.type_node().is_none());
            match container_of(outer).or(returning).or(handed) {
                Some(container) if trace.found == 0 => inner = container,
                _ => return,
            }
        }
    }

    pub fn paths_to(&mut self, expression: P<Node>, t: P<Type>) -> Paths {
        let mut trace = Trace::default();
        let place = self.values_taken_by(t);
        if place.is_empty() {
            return trace.paths;
        }
        if let Some(peer) = comparison_peer_of(expression) {
            self.trace_expression(peer, None, &mut trace);
        } else if self.contextual_type(expression).is_some() || is_default(expression) {
            self.trace_slot(expression, &place, &mut trace);
        } else if let Some(annotation) = asserted_annotation_of(expression) {
            self.trace_annotation(annotation, &place, &mut trace);
        }
        if let Some(alias) = Self::alias_of(t) {
            self.trace_symbol(alias, &mut trace);
        }
        trace.paths
    }

    pub fn paths_from(&mut self, sources: &[P<Symbol>]) -> Paths {
        let mut trace = Trace::default();
        for &source in sources {
            self.trace_symbol(source, &mut trace);
        }
        trace.paths
    }
}
