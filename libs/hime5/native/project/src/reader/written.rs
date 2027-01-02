use std::borrow::Cow;
use std::collections::HashMap;
use std::rc::Rc;

use hime5_facts::Value;
use tsrs_ast::{Kind, Node, Symbol, SymbolFlags};
use tsrs_checker::Type;
use tsrs_core::P;

use super::Reader;
use super::parts::{Bindings, Portion, Step, Written, distinct};
use super::produced::promises_unwritten;
use super::slots::{alias_declaration_of, annotation_of};
use super::values::literals_of;
use crate::syntax;

const ITERATOR: &str = "iterator";
const MAXIMUM_NESTING: usize = 4;
const AWAITED: &str = "Awaited";
const PASSING_TYPES: [&str; 2] = ["NoInfer", "Readonly"];
const PROMISES: [&str; 2] = ["Promise", "PromiseLike"];

#[derive(Default)]
struct Passed {
    within: Vec<P<Node>>,
    written: HashMap<P<Node>, Vec<Bindings>>,
}

impl Passed {
    fn enters(&mut self, written: &Written) -> bool {
        let passed = self.written.entry(written.node).or_default();
        let is_new = !passed
            .iter()
            .any(|bindings| Rc::ptr_eq(bindings, &written.bindings));
        if is_new {
            passed.push(Rc::clone(&written.bindings));
        }
        is_new
    }
}

fn members_of(type_node: P<Node>) -> Option<&'static [P<Node>]> {
    match type_node.kind() {
        Kind::UnionType => Some(syntax::union_members_of(type_node)),
        Kind::IntersectionType => Some(
            type_node
                .as_intersection_type_node()
                .union_or_intersection_type_node_base
                .types
                .nodes(),
        ),
        _ => None,
    }
}

fn inner_of(type_node: P<Node>) -> Option<P<Node>> {
    match type_node.kind() {
        Kind::ParenthesizedType | Kind::OptionalType | Kind::NamedTupleMember => {
            type_node.type_node()
        }
        Kind::TypeOperator => {
            let operator = type_node.as_type_operator_node();
            (operator.operator == Kind::ReadonlyKeyword).then_some(operator.type_)
        }
        _ => None,
    }
}

fn rest_of(element: P<Node>) -> Option<P<Node>> {
    let is_rest = match element.kind() {
        Kind::RestType => true,
        Kind::NamedTupleMember => element.as_named_tuple_member().dot_dot_dot_token.is_some(),
        _ => false,
    };
    is_rest.then(|| element.type_node()).flatten()
}

fn keys_taken_from(type_node: P<Node>) -> Option<P<Node>> {
    if type_node.kind() != Kind::TypeOperator {
        return None;
    }
    let operator = type_node.as_type_operator_node();
    (operator.operator == Kind::KeyOfKeyword).then_some(operator.type_)
}

pub fn steps_named_by(index: P<Type>) -> Vec<Step> {
    literals_of(index)
        .into_iter()
        .map(|value| match value {
            Value::Text(name) => Step::Property(name.into(), None),
            Value::Number(position) => Step::Element(position.to_string().parse().ok()),
        })
        .collect()
}

fn awaited_in(template: P<Node>) -> Option<P<Node>> {
    if template.kind() != Kind::TypeReference {
        return None;
    }
    let reference = template.as_type_reference_node();
    syntax::is_named(reference.type_name, AWAITED)
        .then(|| template.type_arguments().first().copied())
        .flatten()
}

fn mapped_over(mapped: P<Node>) -> Option<P<Node>> {
    let template = mapped.as_mapped_type_node().type_?;
    let template = awaited_in(template).unwrap_or(template);
    (template.kind() == Kind::IndexedAccessType)
        .then(|| template.as_indexed_access_type_node().object_type)
}

fn indexed_type_in(declaration: P<Node>) -> Option<P<Node>> {
    declaration
        .members()
        .iter()
        .find(|member| member.kind() == Kind::IndexSignature)?
        .type_node()
}

pub fn iterated_type_in(declaration: P<Node>) -> Option<P<Node>> {
    let iterator = declaration.members().iter().find(|member| {
        member
            .name()
            .filter(|name| name.kind() == Kind::ComputedPropertyName)
            .and_then(|name| name.expression())
            .filter(|key| key.kind() == Kind::PropertyAccessExpression)
            .and_then(|key| key.name())
            .is_some_and(|name| name.text() == ITERATOR)
    })?;
    let returned = iterator
        .type_node()
        .filter(|returned| returned.kind() == Kind::TypeReference)?;
    returned.type_arguments().first().copied()
}

fn called_type_in(declaration: P<Node>) -> Option<P<Node>> {
    declaration
        .members()
        .iter()
        .copied()
        .find(|member| member.kind() == Kind::CallSignature)
}

const fn is_function(kind: Kind) -> bool {
    matches!(
        kind,
        Kind::ArrowFunction
            | Kind::CallSignature
            | Kind::FunctionDeclaration
            | Kind::FunctionExpression
            | Kind::FunctionType
            | Kind::MethodDeclaration
            | Kind::MethodSignature
    )
}

fn is_bindable(type_node: P<Node>, named: P<Symbol>) -> bool {
    type_node.kind() == Kind::ThisType || named.flags().intersects(SymbolFlags::TypeParameter)
}

impl Reader<'_> {
    pub fn referenced(&mut self, type_node: P<Node>) -> Option<P<Symbol>> {
        match type_node.kind() {
            Kind::TypeReference => self.symbol_at(type_node.as_type_reference_node().type_name),
            Kind::ExpressionWithTypeArguments => self.symbol_at(type_node.expression()?),
            Kind::NewExpression | Kind::JsxOpeningElement | Kind::JsxSelfClosingElement => {
                self.symbol_at(syntax::callee_of(type_node)?)
            }
            Kind::ClassDeclaration => self.symbol_at(type_node.name()?),
            Kind::ThisType => self.symbol_at(syntax::declaring_type_of(type_node)?.name()?),
            _ => None,
        }
    }

    pub fn bound(&mut self, parameters: &[P<Node>], given: &Written) -> Bindings {
        let declared = parameters.first().and_then(|parameter| parameter.parent());
        if declared == Some(given.node) {
            return Rc::clone(&given.bindings);
        }
        let arguments = given.arguments();
        parameters
            .iter()
            .enumerate()
            .filter_map(|(index, &parameter)| {
                let symbol = self.symbol_at(parameter.name()?)?;
                let filled = match arguments.get(index) {
                    Some(argument) => argument.clone(),
                    None => Written::new(parameter.as_type_parameter_declaration().default_type?),
                };
                Some((symbol, filled))
            })
            .collect()
    }

    fn named_type(&mut self, written: &Written) -> Written {
        if written.held().is_some() {
            return written.clone();
        }
        if let Some(inner) = inner_of(written.node) {
            return self.named_type(&written.beside(inner));
        }
        let Some(symbol) = self.referenced(written.node) else {
            return written.clone();
        };
        let bound = written.bindings.iter().find(|(name, _)| *name == symbol);
        if let Some((_, given)) = bound
            && is_bindable(written.node, symbol)
        {
            return self.named_type(given);
        }
        match &written.arguments()[..] {
            [passed] if symbol.name() == AWAITED => match &self.awaited(passed)[..] {
                [only] => only.clone(),
                _ => written.clone(),
            },
            [passed] if PASSING_TYPES.contains(&symbol.name()) => self.named_type(passed),
            _ => written.clone(),
        }
    }

    pub fn resolved_type(&mut self, written: &Written) -> Written {
        let named = self.named_type(written);
        if named.node.kind() != Kind::IndexedAccessType || named.bindings.is_empty() {
            return named;
        }
        let resolved = self.entered_once(named.node, |reader| {
            let held = reader.accessed_by(&named);
            held.iter().map(|held| reader.resolved_type(held)).collect()
        });
        match &resolved[..] {
            [only] => only.clone(),
            _ => named,
        }
    }

    fn awaited_besides(&mut self, written: &Written, passed: &mut Vec<P<Node>>) -> Vec<Written> {
        let held = self.resolved_type(written);
        if promises_unwritten(held.node) {
            if passed.contains(&held.node) {
                return Vec::new();
            }
            passed.push(held.node);
            let returned = self.returned_within(&held);
            return returned
                .iter()
                .flat_map(|returned| self.awaited_besides(returned, passed))
                .collect();
        }
        let is_promise = self
            .referenced(held.node)
            .is_some_and(|named| PROMISES.contains(&named.name()));
        match held.arguments().first() {
            Some(promised) if is_promise => self.awaited_besides(promised, passed),
            _ => vec![held],
        }
    }

    pub fn awaited(&mut self, written: &Written) -> Vec<Written> {
        self.awaited_besides(written, &mut Vec::new())
    }

    pub fn is_aliased(&mut self, written: &Written) -> bool {
        self.referenced(written.node)
            .and_then(alias_declaration_of)
            .is_some()
    }

    pub fn unaliased(&mut self, written: &Written) -> Option<Written> {
        let alias = self
            .referenced(written.node)
            .and_then(alias_declaration_of)?;
        let bindings = self.bound(alias.type_parameters(), written);
        Some(Written::bound_by(alias.type_node()?, bindings))
    }

    fn unfold(&mut self, written: &Written, passed: &mut Passed, found: &mut Vec<Written>) {
        let written = self.named_type(written);
        if let Some(held) = written.held() {
            for held in held {
                self.unfold(held, passed, found);
            }
            return;
        }
        if passed.within.contains(&written.node) || !passed.enters(&written) {
            return;
        }
        passed.within.push(written.node);
        let queried = if written.node.kind() == Kind::TypeQuery {
            self.queried(written.node.as_type_query_node().expr_name)
        } else {
            Vec::new()
        };
        if !queried.is_empty() {
            for held in &queried {
                self.unfold(held, passed, found);
            }
        } else if let Some(members) = members_of(written.node) {
            for &member in members {
                self.unfold(&written.beside(member), passed, found);
            }
        } else {
            found.push(written.clone());
            if let Some(body) = self.unaliased(&written) {
                self.unfold(&body, passed, found);
            }
        }
        passed.within.pop();
    }

    pub fn unfolded(&mut self, written: &Written) -> Vec<Written> {
        let mut found = Vec::new();
        self.unfold(written, &mut Passed::default(), &mut found);
        found
    }

    fn add_leaves(&mut self, written: &Written, passed: &mut Passed, found: &mut Vec<Written>) {
        let written = self.resolved_type(written);
        if let Some(held) = written.held() {
            for held in held {
                self.add_leaves(held, passed, found);
            }
            return;
        }
        if passed.within.contains(&written.node) || !passed.enters(&written) {
            return;
        }
        if written.node.kind() != Kind::UnionType {
            found.push(written);
            return;
        }
        passed.within.push(written.node);
        for &member in syntax::union_members_of(written.node) {
            self.add_leaves(&written.beside(member), passed, found);
        }
        passed.within.pop();
    }

    pub fn leaves_of(&mut self, written: &Written) -> Vec<Written> {
        let mut found = Vec::new();
        self.add_leaves(written, &mut Passed::default(), &mut found);
        found
    }

    fn bases_of(&mut self, written: &Written) -> Vec<Written> {
        let declarations = self
            .referenced(written.node)
            .map_or(&[][..], |symbol| symbol.declarations());
        let mut bases = Vec::new();
        for declaration in declarations {
            if !matches!(
                declaration.kind(),
                Kind::ClassDeclaration | Kind::InterfaceDeclaration
            ) {
                continue;
            }
            let bindings = self.bound(declaration.type_parameters(), written);
            for &node in tsrs_ast::get_extends_heritage_clause_elements(*declaration) {
                let bindings = Rc::clone(&bindings);
                bases.extend(self.unfolded(&Written::bound_by(node, bindings)));
            }
        }
        bases
    }

    pub fn inherited_as(&mut self, written: &Written, wanted: P<Symbol>) -> Option<Written> {
        let mut passed = Vec::new();
        let mut reached = self.bases_of(written);
        while let Some(base) = reached.pop() {
            let Some(symbol) = self.referenced(base.node) else {
                continue;
            };
            if symbol == wanted {
                return Some(base);
            }
            if !passed.contains(&symbol) {
                passed.push(symbol);
                reached.extend(self.bases_of(&base));
            }
        }
        None
    }

    fn bound_in(&mut self, owner: P<Node>, written: &Written) -> Option<Bindings> {
        let holder = self.referenced(written.node)?;
        if holder.declarations().contains(&owner) {
            return Some(self.bound(owner.type_parameters(), written));
        }
        let declaring = owner.name().and_then(|name| self.symbol_at(name))?;
        let base = self.inherited_as(written, declaring)?;
        Some(self.bound(owner.type_parameters(), &base))
    }

    fn bound_at(&mut self, declaration: P<Node>, written: &Written) -> Option<Bindings> {
        let holder = declaration.parent()?;
        let owner = if holder.kind() == Kind::Constructor {
            holder.parent()?
        } else {
            holder
        };
        match owner.kind() {
            Kind::ClassDeclaration | Kind::InterfaceDeclaration => self.bound_in(owner, written),
            _ => (owner == written.node).then(|| Rc::clone(&written.bindings)),
        }
    }

    fn inherited_members(&mut self, written: &Written, step: &Step) -> Vec<Written> {
        let mut bases = self.bases_of(written);
        bases.retain(|base| !self.is_aliased(base));
        bases
            .iter()
            .flat_map(|base| self.parts_once_entered(base, step))
            .collect()
    }

    fn stated_by(&mut self, member: &Written) -> Vec<Written> {
        if matches!(
            member.node.kind(),
            Kind::MethodSignature | Kind::MethodDeclaration
        ) {
            return vec![member.clone()];
        }
        if let Some(annotation) = annotation_of(member.node) {
            return vec![member.beside(annotation)];
        }
        match member.node.kind() {
            Kind::GetAccessor => self.returned_from(member),
            Kind::PropertyDeclaration => member
                .node
                .initializer()
                .map_or_else(Vec::new, |given| self.written_within(member, given)),
            _ => Vec::new(),
        }
    }

    fn members_named(&mut self, written: &Written, name: &str, step: &Step) -> Vec<Written> {
        let t = self.type_from(written.node);
        let declarations = self
            .property_of(t, name)
            .map_or(&[][..], |property| property.declarations());
        if declarations.is_empty() {
            return self.types_within(written, indexed_type_in);
        }
        let mut members = Vec::new();
        let mut is_inherited = false;
        for &declaration in declarations {
            let bindings = self.bound_at(declaration, written);
            is_inherited |= bindings.is_none();
            let bindings = bindings.unwrap_or_else(|| Rc::clone(&written.bindings));
            let member = Written::bound_by(declaration, bindings);
            members.extend(self.stated_by(&member));
        }
        if is_inherited {
            let inherited = self.inherited_members(written, step);
            if !inherited.is_empty() {
                return inherited;
            }
        }
        members
    }

    fn types_within(
        &mut self,
        written: &Written,
        find: fn(P<Node>) -> Option<P<Node>>,
    ) -> Vec<Written> {
        if written.node.kind() == Kind::TypeLiteral {
            return find(written.node)
                .map(|node| written.beside(node))
                .into_iter()
                .collect();
        }
        let Some(holder) = self.referenced(written.node) else {
            return Vec::new();
        };
        holder
            .declarations()
            .iter()
            .filter(|declaration| declaration.kind() == Kind::InterfaceDeclaration)
            .filter_map(|&declaration| {
                let bindings = self.bound(declaration.type_parameters(), written);
                Some(Written::bound_by(find(declaration)?, bindings))
            })
            .collect()
    }

    fn mapped_types(&mut self, mapped: &Written, step: &Step) -> Vec<Written> {
        let template = mapped.node.as_mapped_type_node().type_;
        if let Some(source) = mapped_over(mapped.node) {
            let parts = self.parts_after(&mapped.beside(source), step);
            if template.and_then(awaited_in).is_none() {
                return parts;
            }
            return parts.iter().flat_map(|part| self.awaited(part)).collect();
        }
        let Some(template) = template else {
            return Vec::new();
        };
        let mut part = mapped.beside(template);
        if let Step::Property(name, _) = step {
            part.bindings = self.keyed(mapped, name.clone());
        }
        vec![part]
    }

    fn keyed(&mut self, mapped: &Written, name: Cow<'static, str>) -> Bindings {
        let parameter = mapped.node.as_mapped_type_node().type_parameter;
        let key = parameter.name().and_then(|name| self.symbol_at(name));
        let keys = parameter.as_type_parameter_declaration().constraint;
        let mut bindings = mapped.bindings.to_vec();
        bindings.extend(key.zip(keys).map(|(key, keys)| {
            let mut named = mapped.beside(keys);
            named.portion = Portion::Key(name);
            (key, named)
        }));
        Rc::from(bindings)
    }

    fn element_of_tuple(&mut self, tuple: &Written, index: Option<usize>) -> Vec<Written> {
        let elements = tuple.node.as_tuple_type_node().elements().nodes();
        let skipped = tuple.skipped();
        let reached = index.map_or_else(
            || elements.iter().skip(skipped).copied().collect(),
            |index| {
                let stated = elements.get(index + skipped).or_else(|| elements.last());
                stated.copied().into_iter().collect::<Vec<_>>()
            },
        );
        let mut held = Vec::new();
        for element in reached {
            match rest_of(element) {
                Some(rest) => {
                    held.extend(self.parts_after(&tuple.beside(rest), &Step::Element(None)));
                }
                None => held.push(tuple.beside(element)),
            }
        }
        distinct(held)
    }

    fn element_of_list(&mut self, list: &Written) -> Vec<Written> {
        let mut held = self.types_within(list, indexed_type_in);
        if held.is_empty() {
            held = self.types_within(list, iterated_type_in);
        }
        if held.is_empty() {
            return list.arguments().into_iter().take(1).collect();
        }
        held
    }

    fn called_by(&mut self, function: &Written) -> Vec<Written> {
        if tsrs_ast::is_function_like(function.node) {
            return vec![function.clone()];
        }
        self.types_within(function, called_type_in)
    }

    fn parameter_of(&mut self, called: &Written, index: usize) -> Vec<Written> {
        let Some((parameter, annotation)) = syntax::parameter_at(called.node, index)
            .and_then(|parameter| Some((parameter, parameter.type_node()?)))
        else {
            return Vec::new();
        };
        let annotated = called.beside(annotation);
        if !syntax::is_rest(parameter) {
            return vec![annotated];
        }
        let position = syntax::position_within(parameter, index);
        self.parts_after(&annotated, &Step::Element(Some(position)))
    }

    fn parameters_by(&mut self, function: &Written, index: usize) -> Vec<Written> {
        let called = self.called_by(function);
        called
            .iter()
            .flat_map(|called| self.parameter_of(called, index))
            .collect()
    }

    fn returned_by(&mut self, function: &Written) -> Vec<Written> {
        self.called_by(function)
            .iter()
            .flat_map(|called| self.returned_from(called))
            .collect()
    }

    pub fn accessed_by(&mut self, access: &Written) -> Vec<Written> {
        let node = access.node.as_indexed_access_type_node();
        let object = access.beside(node.object_type);
        let parts = self
            .steps_by(&access.beside(node.index_type))
            .iter()
            .flat_map(|step| self.parts_after(&object, step))
            .collect();
        distinct(parts)
    }

    fn steps_by(&mut self, index: &Written) -> Vec<Step> {
        let index = self.resolved_type(index);
        if let Portion::Key(name) = index.portion {
            return vec![Step::Property(name, None)];
        }
        if let Some(operand) = keys_taken_from(index.node).filter(|_| !index.bindings.is_empty()) {
            let held = self.type_written(&index.beside(operand));
            return self
                .properties_of(held)
                .iter()
                .map(|&property| Step::Property(syntax::display_name(property), None))
                .collect();
        }
        if index.node.kind() == Kind::NumberKeyword {
            return vec![Step::Element(None)];
        }
        let t = self.type_from(index.node);
        steps_named_by(t)
    }

    fn indexed_parts(&mut self, access: &Written, step: &Step) -> Vec<Written> {
        let held = self.accessed_by(access);
        Written::any_of(held).map_or_else(Vec::new, |held| self.parts_after(&held, step))
    }

    fn parts_of_one(&mut self, written: &Written, step: &Step) -> Vec<Written> {
        match (written.node.kind(), step) {
            (Kind::MappedType, Step::Property(..) | Step::Element(_)) => {
                self.mapped_types(written, step)
            }
            (Kind::IndexedAccessType, _) => self.indexed_parts(written, step),
            (Kind::TupleType, Step::Element(index)) => self.element_of_tuple(written, *index),
            (kind, Step::Element(None)) if is_function(kind) => {
                let parameters = written.node.parameters();
                (0..parameters.len())
                    .flat_map(|index| self.parameter_of(written, index))
                    .collect()
            }
            (
                Kind::ArrayType | Kind::TypeReference | Kind::NewExpression | Kind::TypeLiteral,
                Step::Element(_),
            ) => self.element_of_list(written),
            (
                Kind::ExpressionWithTypeArguments | Kind::NewExpression | Kind::TypeReference,
                Step::Argument(index),
            ) => written
                .arguments()
                .into_iter()
                .skip(*index)
                .take(1)
                .collect(),
            (
                Kind::TypeReference
                | Kind::TypeLiteral
                | Kind::NewExpression
                | Kind::ExpressionWithTypeArguments
                | Kind::ClassDeclaration,
                Step::Property(name, _),
            ) => self.members_named(written, name, step),
            (Kind::ObjectLiteralExpression, Step::Property(name, _)) => {
                self.member_of_object(written, name, step)
            }
            (Kind::ArrayLiteralExpression, Step::Element(index)) => {
                self.element_of_array(written, *index)
            }
            (kind, Step::Argument(0)) if is_function(kind) => self.awaited(written),
            (_, Step::Returned) => self.returned_by(written),
            (_, Step::Parameter(index)) => self.parameters_by(written, *index),
            (_, Step::Parameters) => self.called_by(written),
            (kind, Step::Element(Some(index))) if is_function(kind) => {
                self.parameter_of(written, *index)
            }
            _ => Vec::new(),
        }
    }

    fn entered_once(
        &mut self,
        node: P<Node>,
        read: impl FnOnce(&mut Self) -> Vec<Written>,
    ) -> Vec<Written> {
        let passed = self.entered.iter().filter(|&&entered| entered == node);
        if passed.count() >= MAXIMUM_NESTING {
            return Vec::new();
        }
        self.entered.push(node);
        let parts = read(self);
        self.entered.pop();
        parts
    }

    fn parts_once_entered(&mut self, written: &Written, step: &Step) -> Vec<Written> {
        self.entered_once(written.node, |reader| reader.parts_of_one(written, step))
    }

    fn admits(&mut self, written: &Written, object: P<Node>, wanted: &str) -> bool {
        syntax::values_given_in(object)
            .into_iter()
            .filter_map(|(name, given)| {
                let value = syntax::literal_value_at(given)?;
                (name != wanted).then_some((name, value))
            })
            .all(|(name, value)| {
                let step = Step::Property(name, None);
                self.parts_once_entered(written, &step).iter().all(|part| {
                    let part = self.resolved_type(part);
                    if let Portion::Key(name) = &part.portion {
                        return value == Value::Text(name);
                    }
                    let t = self.type_from(part.node);
                    let taken = literals_of(t);
                    taken.is_empty() || taken.contains(&value)
                })
            })
    }

    pub fn branches_of(&mut self, written: &Written) -> Vec<Written> {
        let mut branches = self.unfolded(written);
        branches.retain(|branch| !self.is_aliased(branch));
        branches
    }

    pub fn parts_after(&mut self, written: &Written, step: &Step) -> Vec<Written> {
        let mut branches = self.branches_of(written);
        if let Step::Property(name, Some(object)) = step
            && branches.len() > 1
        {
            branches.retain(|branch| self.admits(branch, *object, name));
        }
        branches
            .iter()
            .flat_map(|branch| self.parts_once_entered(branch, step))
            .collect()
    }

    pub fn parts_along(&mut self, written: &Written, steps: &[Step]) -> Vec<Written> {
        let mut parts = vec![written.clone()];
        for step in steps {
            parts = parts
                .iter()
                .flat_map(|part| self.parts_after(part, step))
                .collect();
        }
        parts
    }

    pub fn unfilled_in(&mut self, written: &Written) -> Option<P<Symbol>> {
        self.referenced(written.node)
            .filter(|symbol| symbol.flags().intersects(SymbolFlags::TypeParameter))
    }

    pub fn type_written(&mut self, written: &Written) -> P<Type> {
        let written = self.resolved_type(written);
        self.type_from(written.node)
    }
}
