use std::rc::Rc;

use hime5_facts::paths::{self, NODE_MODULES};
use hime5_facts::{Concept, Owner, OwnerScan, Problem, Rule, Text, owned};
use tsrs_ast::{Kind, Node, SourceFile};
use tsrs_core::P;

use super::{Project, ProjectFile};
use crate::reader::{Values, literal_union_of};
use crate::syntax::{
    self, Key, is_declaration_const, is_module_const, is_module_type, key_of, nodes_in,
};

const MISSING_ID: &str = "@hime5 needs a concept id.";
const MISPLACED: &str = "@hime5 registers a concept only on a module-scope const or a module-scope type that no value derives.";
const GENERIC: &str = "@hime5 does not go on a generic type, because it is a template and not a concept. Remove the tag.";

pub struct Holder {
    pub key: Key,
    pub concept: Concept,
    pub values: Values,
    pub derived_from: Vec<Key>,
    pub is_hidden: bool,
    pub is_widened: bool,
}

#[derive(Default)]
pub struct Scan {
    pub facts: OwnerScan,
    pub owners: Vec<Rc<Holder>>,
    pub type_sets: Vec<Values>,
}

impl Scan {
    fn add_owner(&mut self, holder: Holder, derived_from: Vec<Text>) {
        self.facts.owners.push(Owner {
            concept: holder.concept.clone(),
            values: owned(&holder.values),
            derived_from,
            is_hidden: holder.is_hidden,
            is_widened: holder.is_widened,
        });
        self.owners.push(Rc::new(holder));
    }
}

impl Project<'_> {
    fn upstream_concept_at(&mut self, node: P<Node>, key: Key, concept: &str) -> Concept {
        Concept {
            package: Some(syntax::package_of(key.file).into()),
            upstream: true,
            ..self.concept_at(node, key, concept)
        }
    }

    fn scan_problem_at(&mut self, node: P<Node>, message: &str) -> Problem {
        self.problem_at(node, Rule::OwnerAnnotation, message.to_owned())
    }

    fn values_of_type(&mut self, node: P<Node>) -> Option<Values> {
        let t = self.reader.type_at(node.name()?);
        literal_union_of(t)
    }

    fn scan_const(&mut self, node: P<Node>, concept: &str, scan: &mut Scan) {
        let Some(key) = key_of(node) else {
            return;
        };
        let placed = self.concept_at(node, key, concept);
        if let Some(values) = self.reader.owner_values_of(node) {
            let sources = self.reader.derivation_sources_of(node);
            let derived_from = sources.iter().map(|&key| self.text_of(key)).collect();
            let holder = Holder {
                key,
                concept: placed.clone(),
                values,
                derived_from: sources,
                is_hidden: false,
                is_widened: self.reader.spelled_values_of(node).is_none(),
            };
            scan.add_owner(holder, derived_from);
        }
        scan.facts.concepts.push(placed);
    }

    fn scan_tagged(&mut self, node: P<Node>, concept: &str, scan: &mut Scan) {
        let is_type = is_module_type(node);
        if !is_type && !is_module_const(node) {
            let message = if syntax::is_generic(node) {
                GENERIC
            } else {
                MISPLACED
            };
            let problem = self.scan_problem_at(node, message);
            scan.facts.problems.push(problem);
            return;
        }
        if self.reader.is_derived_target(node) || !is_type && !self.reader.holds_value(node) {
            return;
        }
        if concept.is_empty() {
            let problem = self.scan_problem_at(node, MISSING_ID);
            scan.facts.problems.push(problem);
            return;
        }
        if !is_type {
            self.scan_const(node, concept, scan);
        } else if let Some(key) = key_of(node) {
            let placed = self.concept_at(node, key, concept);
            scan.facts.concepts.push(placed);
            scan.type_sets.extend(self.values_of_type(node));
        }
    }

    fn scan_local(&mut self, taggable: &[P<Node>], scan: &mut Scan) {
        for &node in taggable {
            for tag in self.reader.tags_of(node).iter() {
                self.scan_tagged(node, &tag.concept, scan);
            }
        }
    }

    fn is_tagged_upstream(&mut self, file: P<SourceFile>) -> bool {
        let name = file.file_name();
        name.contains(NODE_MODULES)
            && paths::is_declaration_path(name)
            && file.is_declaration_file()
            && self.reader.is_external(file.as_node())
            && self.reader.is_marked(file)
    }

    fn scan_upstream_const(&mut self, node: P<Node>, concept: &str, scan: &mut Scan) {
        let Some(key) = key_of(node).filter(|_| self.reader.holds_value(node)) else {
            return;
        };
        let placed = self.upstream_concept_at(node, key, concept);
        if let Some(values) = self.reader.spelled_values_of(node) {
            let symbol = node.name().and_then(|name| self.reader.symbol_at(name));
            let holder = Holder {
                key,
                concept: placed.clone(),
                values,
                derived_from: Vec::new(),
                is_hidden: symbol.is_some_and(|symbol| !self.is_readable(symbol)),
                is_widened: false,
            };
            scan.add_owner(holder, Vec::new());
        }
        scan.facts.concepts.push(placed);
    }

    fn scan_upstream_node(&mut self, node: P<Node>, scan: &mut Scan) {
        for tag in self.reader.tags_of(node).iter() {
            if tag.concept.is_empty() {
                continue;
            }
            if is_declaration_const(node) {
                self.scan_upstream_const(node, &tag.concept, scan);
            } else if is_module_type(node)
                && !self.reader.is_derived_type(node)
                && let Some(key) = key_of(node)
            {
                let placed = self.upstream_concept_at(node, key, &tag.concept);
                scan.facts.concepts.push(placed);
                scan.type_sets.extend(self.values_of_type(node));
            }
        }
    }

    fn scan_upstream(&mut self, file: P<SourceFile>, scan: &mut Scan) {
        if !self.is_tagged_upstream(file) {
            return;
        }
        for &statement in file.statements().nodes() {
            if statement.kind() == Kind::VariableStatement {
                let list = statement.as_variable_statement().declaration_list;
                for &node in list.as_variable_declaration_list().declarations.nodes() {
                    self.scan_upstream_node(node, scan);
                }
            } else {
                self.scan_upstream_node(statement, scan);
            }
        }
    }

    pub fn owners_in(&mut self, file: P<SourceFile>) -> Vec<Rc<Holder>> {
        let mut scan = Scan::default();
        if file.is_declaration_file() {
            self.scan_upstream(file, &mut scan);
        } else if self.reader.is_marked(file) {
            self.scan_local(&nodes_in(file).taggable, &mut scan);
        }
        scan.owners
    }
}

pub fn scan_owners(project: &mut Project<'_>, files: &[ProjectFile]) -> Scan {
    let mut scan = Scan::default();
    if project.reader.has_concepts() {
        for &file in project.reader.source_files() {
            project.scan_upstream(file, &mut scan);
        }
        for file in files {
            if project.reader.is_marked(file.source) {
                project.scan_local(&file.nodes.taggable, &mut scan);
            }
        }
    }
    scan.facts.packages = project.package_names(files);
    scan
}
