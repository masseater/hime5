use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, Node, Symbol, SymbolFlags};
use tsrs_checker::{ObjectFlags, Signature, SignatureKind, Type, TypeFlags};
use tsrs_core::P;

use super::Reader;
use super::parts::{Step, Written};
use super::produced::promises_unwritten;
use super::slots::alias_declaration_of;
use super::written::iterated_type_in;
use crate::syntax;

const PASSING_ALIASES: [&str; 2] = ["Awaited", "Readonly"];

type Named = Result<P<Symbol>, P<Type>>;
type Pair = (P<Type>, P<Node>, Vec<P<Node>>);

#[derive(Default)]
pub struct Entered {
    within: Vec<(Named, P<Node>)>,
    passed: FxHashSet<Pair>,
}

impl Reader<'_> {
    fn arguments_of(&mut self, t: P<Type>) -> &'static [P<Type>] {
        if let Some(alias) = t.alias()
            && !alias.type_arguments().is_empty()
        {
            return alias.type_arguments();
        }
        if t.object_flags().intersects(ObjectFlags::Reference) {
            return self.checker.get_type_arguments_exported(t);
        }
        &[]
    }

    pub fn type_given_to(
        &mut self,
        wanted: P<Symbol>,
        returned: P<Type>,
        given: P<Type>,
    ) -> Option<P<Type>> {
        let position = self.arguments_of(returned).iter().position(|held| {
            held.flags().intersects(TypeFlags::TypeParameter) && held.symbol() == Some(wanted)
        })?;
        let members = if given.is_union() {
            given.types()
        } else {
            &[given]
        };
        let same = members
            .iter()
            .find(|member| member.symbol() == returned.symbol())?;
        self.arguments_of(*same).get(position).copied()
    }

    fn references_to(&mut self, symbol: P<Symbol>, count: usize, given: &Written) -> Vec<Written> {
        let unfolded = self.unfolded(given);
        let named: Vec<_> = unfolded
            .iter()
            .filter(|written| self.referenced(written.node) == Some(symbol))
            .cloned()
            .collect();
        if !named.is_empty() || alias_declaration_of(symbol).is_some() {
            return named;
        }
        let inherited: Vec<_> = unfolded
            .iter()
            .filter_map(|written| self.inherited_as(written, symbol))
            .collect();
        if !inherited.is_empty() {
            return inherited;
        }
        let others: Vec<_> = unfolded
            .into_iter()
            .filter(|written| !self.is_aliased(written) && !written.arguments().is_empty())
            .collect();
        match &others[..] {
            [only] if only.arguments().len() == count => others,
            _ => Vec::new(),
        }
    }

    fn given_to_signature(
        &mut self,
        wanted: P<Symbol>,
        signature: P<Signature>,
        given: &Written,
        entered: &mut Entered,
    ) -> Vec<Written> {
        let result = self
            .checker
            .get_return_type_of_signature_exported(signature);
        let mut found = self.given_after(wanted, result, given, &Step::Returned, entered);
        let parameters = signature.parameters();
        for (index, &parameter) in parameters.iter().enumerate() {
            let t = self.type_of(parameter);
            let is_rest = signature.has_rest_parameter() && index + 1 == parameters.len();
            let step = if is_rest && index == 0 {
                Step::Parameters
            } else {
                Step::Parameter(index)
            };
            found.extend(self.given_after(wanted, t, given, &step, entered));
        }
        found
    }

    fn given_to_parts(
        &mut self,
        wanted: P<Symbol>,
        returned: P<Type>,
        given: &Written,
        entered: &mut Entered,
    ) -> Vec<Written> {
        if let Some(signature) = self.signatures_of(returned, SignatureKind::Call).first() {
            return self.given_to_signature(wanted, *signature, given, entered);
        }
        let mut found: Vec<_> = self
            .properties_of(returned)
            .iter()
            .flat_map(|&property| {
                let t = self.type_of(property);
                let step = Step::Property(syntax::display_name(property), None);
                self.given_after(wanted, t, given, &step, entered)
            })
            .collect();
        for indexed in self.checker.get_index_infos_of_type_exported(returned) {
            let held = indexed.value_type();
            found.extend(self.given_after(wanted, held, given, &Step::Element(None), entered));
        }
        found
    }

    fn given_after(
        &mut self,
        wanted: P<Symbol>,
        returned: P<Type>,
        given: &Written,
        step: &Step,
        entered: &mut Entered,
    ) -> Vec<Written> {
        let mut parts = self.parts_after(given, step);
        if matches!(step, Step::Element(None)) || given.held().is_some() {
            parts = Written::any_of(parts).into_iter().collect();
        }
        parts
            .iter()
            .flat_map(|part| self.given_within(wanted, returned, part, entered))
            .collect()
    }

    fn is_iterated_by_first(&mut self, named: P<Symbol>) -> bool {
        named
            .declarations()
            .iter()
            .filter(|declaration| declaration.kind() == Kind::InterfaceDeclaration)
            .any(|&declaration| {
                let first = declaration.type_parameters().first();
                let first = first.and_then(|first| self.symbol_at(first.name()?));
                let item = iterated_type_in(declaration);
                let item = item.and_then(|item| self.referenced(item));
                item.is_some() && item == first
            })
    }

    fn given_to_arguments(
        &mut self,
        wanted: P<Symbol>,
        named: P<Symbol>,
        returned: P<Type>,
        given: &Written,
        entered: &mut Entered,
    ) -> Vec<Written> {
        let held = self.arguments_of(returned);
        let same = self.references_to(named, held.len(), given);
        if let Some(&promised) = held.first()
            && promises_unwritten(given.node)
        {
            return self.given_after(wanted, promised, given, &Step::Argument(0), entered);
        }
        if same.is_empty()
            && let Some(&item) = held.first()
            && self.is_iterated_by_first(named)
        {
            return self.given_after(wanted, item, given, &Step::Element(None), entered);
        }
        if same.is_empty() && given.node.kind() == Kind::ObjectLiteralExpression {
            return self.given_to_parts(wanted, returned, given, entered);
        }
        same.iter()
            .flat_map(|same| {
                let filled = same.arguments();
                held.iter()
                    .zip(filled)
                    .flat_map(|(&held, filled)| self.given_within(wanted, held, &filled, entered))
                    .collect::<Vec<_>>()
            })
            .collect()
    }

    fn given_to_structure(
        &mut self,
        wanted: P<Symbol>,
        returned: P<Type>,
        given: &Written,
        entered: &mut Entered,
    ) -> Vec<Written> {
        if returned.is_union() {
            let (named, built): (Vec<_>, Vec<_>) = returned
                .types()
                .iter()
                .partition(|member| member.symbol() == Some(wanted));
            return [built, named]
                .into_iter()
                .map(|members| {
                    members
                        .into_iter()
                        .flat_map(|&member| self.given_within(wanted, member, given, entered))
                        .collect::<Vec<_>>()
                })
                .find(|found| !found.is_empty())
                .unwrap_or_default();
        }
        if returned.is_tuple_type() {
            return self
                .arguments_of(returned)
                .iter()
                .enumerate()
                .flat_map(|(index, &held)| {
                    self.given_after(wanted, held, given, &Step::Element(Some(index)), entered)
                })
                .collect();
        }
        if self.checker.is_array_type_exported(returned) {
            let Some(&held) = self.arguments_of(returned).first() else {
                return Vec::new();
            };
            return self.given_after(wanted, held, given, &Step::Element(None), entered);
        }
        match returned.symbol() {
            Some(symbol)
                if symbol.flags().intersects(
                    SymbolFlags::TypeLiteral | SymbolFlags::ObjectLiteral | SymbolFlags::Function,
                ) =>
            {
                self.given_to_parts(wanted, returned, given, entered)
            }
            Some(symbol) => self.given_to_arguments(wanted, symbol, returned, given, entered),
            None => Vec::new(),
        }
    }

    fn given_within(
        &mut self,
        wanted: P<Symbol>,
        returned: P<Type>,
        given: &Written,
        entered: &mut Entered,
    ) -> Vec<Written> {
        if returned.flags().intersects(TypeFlags::TypeParameter) {
            let is_wanted = returned.symbol() == Some(wanted);
            return is_wanted.then(|| given.clone()).into_iter().collect();
        }
        let alias = Self::alias_of(returned);
        if let Some(alias) = alias
            && PASSING_ALIASES.contains(&alias.name())
        {
            return self
                .arguments_of(returned)
                .iter()
                .flat_map(|&passed| self.given_within(wanted, passed, given, entered))
                .collect();
        }
        let named = alias.or_else(|| returned.symbol()).ok_or(returned);
        if entered.within.contains(&(named, given.node)) {
            return Vec::new();
        }
        let bound = given.bindings.iter().map(|(_, filled)| filled);
        let bound = bound
            .map(|filled| self.resolved_type(filled).node)
            .collect();
        if !entered.passed.insert((returned, given.node, bound)) {
            return Vec::new();
        }
        entered.within.push((named, given.node));
        let mut found = alias.map_or_else(Vec::new, |alias| {
            self.given_to_arguments(wanted, alias, returned, given, entered)
        });
        if found.is_empty() {
            found = self.given_to_structure(wanted, returned, given, entered);
        }
        entered.within.pop();
        found
    }

    pub fn given_to(
        &mut self,
        wanted: P<Symbol>,
        returned: P<Type>,
        given: &Written,
    ) -> Vec<Written> {
        self.given_within(wanted, returned, given, &mut Entered::default())
    }
}
