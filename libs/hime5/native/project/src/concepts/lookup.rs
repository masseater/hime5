use std::rc::Rc;

use hime5_facts::{Value, is_subset};
use rustc_hash::{FxHashMap, FxHashSet};
use tsrs_ast::{Kind, Node, SourceFile, Symbol};
use tsrs_checker::Type;
use tsrs_core::P;

use super::owners::{Holder, Scan};
use super::{Project, ProjectFile};
use crate::reader::{Traced, is_value_position, vocabulary_of};
use crate::syntax::{
    Key, Spans, declares_a_function, enclosing_constant_of, key_of, literal_value_at,
    source_file_of, without_const_assertions,
};

pub type Holders = Vec<Rc<Holder>>;

pub struct LiteralUse {
    pub value: Value<'static>,
    pub expected: Option<P<Type>>,
    pub owners: Holders,
}

pub struct Lookup {
    known: FxHashMap<Key, Rc<Holder>>,
    outside: FxHashMap<P<SourceFile>, FxHashMap<Key, Rc<Holder>>>,
    behind: FxHashMap<P<Symbol>, Rc<[Rc<Holder>]>>,
}

fn by_key(owners: &[Rc<Holder>]) -> FxHashMap<Key, Rc<Holder>> {
    owners
        .iter()
        .map(|owner| (owner.key, Rc::clone(owner)))
        .collect()
}

fn unique_owners(owners: Holders) -> Holders {
    let mut seen = FxHashSet::default();
    owners
        .into_iter()
        .filter(|owner| seen.insert(owner.key))
        .collect()
}

impl Lookup {
    pub fn new(scan: &Scan) -> Self {
        Self {
            known: by_key(&scan.owners),
            outside: FxHashMap::default(),
            behind: FxHashMap::default(),
        }
    }

    pub fn owns(&self, key: Option<Key>) -> bool {
        key.is_some_and(|key| self.known.contains_key(&key))
    }

    fn owner_of(&mut self, project: &mut Project<'_>, declaration: P<Node>) -> Option<Rc<Holder>> {
        if declaration.kind() != Kind::VariableDeclaration {
            return None;
        }
        let key = key_of(declaration)?;
        if let Some(owner) = self.known.get(&key) {
            return Some(Rc::clone(owner));
        }
        if project.is_own(key.file) {
            return None;
        }
        self.outside
            .entry(key.file)
            .or_insert_with(|| by_key(&project.owners_in(key.file)))
            .get(&key)
            .map(Rc::clone)
    }

    fn search(
        &mut self,
        project: &mut Project<'_>,
        symbol: P<Symbol>,
        seen: &mut FxHashSet<P<Symbol>>,
    ) -> Holders {
        if !seen.insert(symbol) {
            return Vec::new();
        }
        let direct: Vec<_> = symbol
            .declarations()
            .iter()
            .filter_map(|&declaration| self.owner_of(project, declaration))
            .collect();
        if !direct.is_empty() {
            return direct;
        }
        let mut found = Vec::new();
        for &declaration in symbol.declarations() {
            if !is_followable(project, declaration) {
                continue;
            }
            for &referenced in project.reader.referenced_symbols(declaration).iter() {
                found.extend(self.search(project, referenced, seen));
            }
        }
        unique_owners(found)
    }

    fn owners_behind(&mut self, project: &mut Project<'_>, symbol: P<Symbol>) -> Rc<[Rc<Holder>]> {
        if let Some(found) = self.behind.get(&symbol) {
            return Rc::clone(found);
        }
        let found: Rc<[_]> = self
            .search(project, symbol, &mut FxHashSet::default())
            .into();
        self.behind.insert(symbol, Rc::clone(&found));
        found
    }

    pub fn owners_behind_all(
        &mut self,
        project: &mut Project<'_>,
        symbols: &[P<Symbol>],
    ) -> Holders {
        let mut found = Vec::new();
        for &symbol in symbols {
            found.extend(self.owners_behind(project, symbol).iter().map(Rc::clone));
        }
        unique_owners(found)
    }

    fn owners_traced_to(
        &mut self,
        project: &mut Project<'_>,
        node: P<Node>,
        t: P<Type>,
    ) -> Holders {
        let Traced { named, lists } = project.reader.expected_symbols_of(node, t);
        let mut owners = self.owners_behind_all(project, &named);
        for declaration in lists.iter().flat_map(|list| list.declarations()) {
            owners.extend(self.owner_of(project, *declaration));
        }
        unique_owners(owners)
    }

    pub fn literal_use_at(
        &mut self,
        project: &mut Project<'_>,
        literal: P<Node>,
    ) -> Option<LiteralUse> {
        let value = literal_value_at(literal)?;
        let node = without_const_assertions(literal);
        if !is_value_position(node) {
            return None;
        }
        let expected = project.reader.expected_type_of(node);
        Some(LiteralUse {
            value,
            expected,
            owners: self.expected_owners_of(project, node, expected, value),
        })
    }

    fn expected_owners_of(
        &mut self,
        project: &mut Project<'_>,
        node: P<Node>,
        expected: Option<P<Type>>,
        value: Value<'static>,
    ) -> Holders {
        let Some(t) = expected else {
            return Vec::new();
        };
        let Some(vocabulary) = vocabulary_of(t) else {
            return Vec::new();
        };
        if project.reader.accepted_by(t).takes_any(value) {
            return Vec::new();
        }
        let mut owners = self.owners_traced_to(project, node, t);
        owners.retain(|owner| {
            owner.values.contains(&value) && are_nested(&owner.values, &vocabulary)
        });
        let own = enclosing_constant_of(node).and_then(key_of);
        owners.retain(|owner| {
            own.is_none_or(|own| owner.key != own && !owner.derived_from.contains(&own))
        });
        let (readable, hidden): (Holders, Holders) =
            owners.into_iter().partition(|owner| !owner.is_hidden);
        if readable.is_empty() {
            hidden
        } else {
            readable
        }
    }
}

fn are_nested(left: &[Value<'_>], right: &[Value<'_>]) -> bool {
    is_subset(left, right) || is_subset(right, left)
}

pub fn owner_spans_in(file: &ProjectFile, lookup: &Lookup) -> Spans {
    let mut spans = Spans::default();
    for &variable in &file.nodes.variables {
        if lookup.owns(key_of(variable)) {
            spans.add(variable, file.source);
        }
    }
    spans
}

fn is_followable(project: &mut Project<'_>, declaration: P<Node>) -> bool {
    if !matches!(
        declaration.kind(),
        Kind::TypeAliasDeclaration | Kind::VariableDeclaration
    ) {
        return false;
    }
    if declares_a_function(declaration) {
        return false;
    }
    let file = source_file_of(declaration);
    !file.is_declaration_file() || project.reader.is_marked(file)
}

pub fn tagged_type_holders_of(project: &mut Project<'_>, sources: &[P<Symbol>]) -> Holders {
    let mut found = Vec::new();
    for &source in sources {
        for &declaration in source.declarations() {
            if declaration.kind() != Kind::TypeAliasDeclaration {
                continue;
            }
            let reader = &mut project.reader;
            if let Some(id) = reader.concept_id_of(declaration) {
                let t = reader.declared_type(source);
                if let Some(values) = reader.finite_values_of(t)
                    && let Some(key) = key_of(declaration)
                {
                    let concept = project.concept_at(declaration, key, &id);
                    found.push(Rc::new(Holder {
                        key,
                        concept,
                        values,
                        derived_from: Vec::new(),
                        is_hidden: false,
                        is_widened: false,
                    }));
                }
            }
        }
    }
    found
}
