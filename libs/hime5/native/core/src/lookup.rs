use std::rc::Rc;

use rustc_hash::FxHashMap;
use tsrs_ast::{Kind, Node, SourceFile, Symbol};
use tsrs_core::P;

use crate::owners::Owner;
use crate::project::{Key, Place, Project, key_of};
use crate::reader::Values;
use crate::syntax::source_file_of;

const SEARCH_DEPTH: usize = 4;

pub const ACROSS_PACKAGES: &str = "If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.";

pub type Owners = Rc<[Rc<Owner>]>;

pub struct Lookup {
    known: FxHashMap<Key, Rc<Owner>>,
    outside: FxHashMap<P<SourceFile>, FxHashMap<Key, Rc<Owner>>>,
    behind: FxHashMap<P<Symbol>, Owners>,
}

pub struct Holder {
    pub concept: String,
    pub place: String,
    pub name: &'static str,
    pub values: Values,
}

fn by_key(owners: &[Rc<Owner>]) -> FxHashMap<Key, Rc<Owner>> {
    owners
        .iter()
        .map(|owner| (owner.key, Rc::clone(owner)))
        .collect()
}

fn unique_owners(owners: Vec<Rc<Owner>>) -> Vec<Rc<Owner>> {
    let mut seen = rustc_hash::FxHashSet::default();
    owners
        .into_iter()
        .filter(|owner| seen.insert(owner.key))
        .collect()
}

pub fn holder_of(owner: &Owner) -> Holder {
    Holder {
        concept: owner.concept.clone(),
        place: owner.place.clone(),
        name: owner.key.name,
        values: Rc::clone(&owner.values),
    }
}

pub fn describe_holders(holders: &[Holder]) -> String {
    holders
        .iter()
        .map(|holder| format!("{} ({}) at {}", holder.concept, holder.name, holder.place))
        .collect::<Vec<_>>()
        .join(", ")
}

impl Lookup {
    pub fn new(owners: &[Rc<Owner>]) -> Self {
        Self {
            known: by_key(owners),
            outside: FxHashMap::default(),
            behind: FxHashMap::default(),
        }
    }

    pub fn known(&self, key: Key) -> Option<&Rc<Owner>> {
        self.known.get(&key)
    }

    fn owner_of(&mut self, project: &mut Project<'_>, declaration: P<Node>) -> Option<Rc<Owner>> {
        if declaration.kind() != Kind::VariableDeclaration {
            return None;
        }
        let key = key_of(declaration)?;
        if let Some(owner) = self.known.get(&key) {
            return Some(Rc::clone(owner));
        }
        if project.own.contains(&key.file) {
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
        ancestors: &mut Vec<P<Symbol>>,
    ) -> Vec<Rc<Owner>> {
        let direct: Vec<_> = symbol
            .declarations()
            .iter()
            .filter_map(|&declaration| self.owner_of(project, declaration))
            .collect();
        if !direct.is_empty() || ancestors.len() >= SEARCH_DEPTH {
            return direct;
        }
        let mut found = Vec::new();
        ancestors.push(symbol);
        for &declaration in symbol.declarations() {
            if !is_followable(project, declaration) {
                continue;
            }
            for &referenced in project.reader.referenced_symbols(declaration).iter() {
                if !ancestors.contains(&referenced) {
                    found.extend(self.search(project, referenced, ancestors));
                }
            }
        }
        ancestors.pop();
        unique_owners(found)
    }

    fn owners_behind(&mut self, project: &mut Project<'_>, symbol: P<Symbol>) -> Owners {
        if let Some(found) = self.behind.get(&symbol) {
            return Rc::clone(found);
        }
        let found: Owners = self.search(project, symbol, &mut Vec::new()).into();
        self.behind.insert(symbol, Rc::clone(&found));
        found
    }

    pub fn owners_behind_all(
        &mut self,
        project: &mut Project<'_>,
        symbols: &[P<Symbol>],
    ) -> Vec<Rc<Owner>> {
        let mut found = Vec::new();
        for &symbol in symbols {
            found.extend(self.owners_behind(project, symbol).iter().map(Rc::clone));
        }
        unique_owners(found)
    }
}

fn is_followable(project: &mut Project<'_>, declaration: P<Node>) -> bool {
    if !matches!(
        declaration.kind(),
        Kind::TypeAliasDeclaration | Kind::VariableDeclaration
    ) {
        return false;
    }
    let file = source_file_of(declaration);
    !file.is_declaration_file() || project.reader.marks_of(file).owner
}

pub fn tagged_type_holders_of(project: &mut Project<'_>, sources: &[P<Symbol>]) -> Vec<Holder> {
    let mut found = Vec::new();
    for &source in sources {
        for &declaration in source.declarations() {
            if declaration.kind() != Kind::TypeAliasDeclaration {
                continue;
            }
            let reader = &mut project.reader;
            if let Some(concept) = reader.concept_id_of(declaration) {
                let t = reader.declared_type(source);
                if let Some(values) = reader.finite_values_of(t)
                    && let Some(name) = declaration.name()
                {
                    let Place { file, line, .. } = project.place_of(declaration);
                    found.push(Holder {
                        concept,
                        place: format!("{file}:{line}"),
                        name: name.text(),
                        values,
                    });
                }
            }
        }
    }
    found
}
