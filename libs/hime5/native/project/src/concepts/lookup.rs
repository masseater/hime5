use std::rc::Rc;

use hime5_facts::{Value, is_subset};
use rustc_hash::{FxHashMap, FxHashSet};
use tsrs_ast::{Kind, Node, SourceFile, Symbol};
use tsrs_checker::Type;
use tsrs_core::P;

use super::owners::{Holder, Scan};
use super::{Project, ProjectFile};
use crate::reader::{Paths, is_value_position, vocabulary_of};
use crate::syntax::{
    Key, Spans, enclosing_constant_of, key_of, literal_value_at, without_const_assertions,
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

    fn collect_owners(
        &mut self,
        project: &mut Project<'_>,
        paths: &Paths,
        before: Option<P<Node>>,
        seen: &mut FxHashSet<P<Node>>,
    ) -> Holders {
        let mut found = Vec::new();
        for reached in paths.after(before) {
            if !seen.insert(reached) {
                continue;
            }
            match self.owner_of(project, reached) {
                Some(owner) => found.push(owner),
                None => found.extend(self.collect_owners(project, paths, Some(reached), seen)),
            }
        }
        found
    }

    pub fn owners_along(&mut self, project: &mut Project<'_>, paths: &Paths) -> Holders {
        let found = self.collect_owners(project, paths, None, &mut FxHashSet::default());
        unique_owners(found)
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
        let paths = project.reader.paths_to(node, t);
        let mut owners = self.owners_along(project, &paths);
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
