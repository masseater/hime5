use std::rc::Rc;

use tsrs_ast::{Kind, Node, SourceFile};
use tsrs_core::P;

use crate::facts::{Candidate, Concept, Holder, Owner as OwnerFacts, OwnerScan, Problem};
use crate::nodes::nodes_in;
use crate::project::{Key, Project, key_of};
use crate::reader::Values;
use crate::syntax::{self, NODE_MODULES};
use crate::tags::{is_declaration_const, is_module_const, is_module_type, module_declarations_in};
use crate::value::OwnedValue;

const OWNER_RULE: &str = "owner-annotation";
const MISSING_ID: &str = "@hime5 needs a concept id.";
const MISPLACED: &str = "@hime5 registers a concept only on a module-scope const or a module-scope type that no value derives.";
const GENERIC: &str = "@hime5 does not go on a generic type, because it is a template and not a concept. Remove the tag.";

pub struct Owner {
    pub key: Key,
    pub concept: String,
    pub place: String,
    pub values: Values,
}

#[derive(Default)]
pub struct Scan {
    pub facts: OwnerScan,
    pub owners: Vec<Rc<Owner>>,
}

pub fn owned_values(values: &Values) -> Vec<OwnedValue> {
    values
        .iter()
        .map(|&value| OwnedValue::from(value))
        .collect()
}

impl Project<'_> {
    pub fn concept_at(&mut self, node: P<Node>, key: Key, concept: &str) -> Concept {
        let place = self.place_of(node);
        Concept {
            key: self.text_of(key),
            id: concept.into(),
            name: key.name.into(),
            file: place.file,
            line: place.line,
            column: place.column,
            package: self.scope_of(key.file).name.as_deref().map(Into::into),
            upstream: false,
        }
    }

    fn upstream_concept_at(&mut self, node: P<Node>, key: Key, concept: &str) -> Concept {
        Concept {
            package: Some(syntax::package_of(key.file.file_name()).into()),
            upstream: true,
            ..self.concept_at(node, key, concept)
        }
    }

    fn scan_problem_at(&mut self, node: P<Node>, message: &str) -> Problem {
        self.problem_at(node, OWNER_RULE, message.to_owned())
    }

    fn scan_const(&mut self, node: P<Node>, concept: &str, scan: &mut Scan) {
        let Some(key) = key_of(node) else {
            return;
        };
        let placed = self.concept_at(node, key, concept);
        if let Some(values) = self.reader.owner_values_of(node) {
            let derived_from = self.reader.derivation_sources_of(node);
            scan.facts.owners.push(OwnerFacts {
                concept: placed.clone(),
                values: owned_values(&values),
                distinct_reason: self.reader.distinct_reason_of(node),
                derived_from: derived_from
                    .into_iter()
                    .map(|key| self.text_of(key))
                    .collect(),
            });
            scan.owners.push(Rc::new(Owner {
                key,
                concept: concept.to_owned(),
                place: placed.place(),
                values,
            }));
        }
        scan.facts.concepts.push(placed);
    }

    fn scan_annotated(&mut self, node: P<Node>, concept: &str, scan: &mut Scan) {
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
        if self.reader.is_derived_target(node) {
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
        }
    }

    pub fn scan_local(&mut self, annotatable: &[P<Node>], scan: &mut Scan) {
        for &node in annotatable {
            for annotation in self.reader.annotations_of(node).iter() {
                self.scan_annotated(node, &annotation.concept, scan);
            }
        }
    }

    fn is_tagged_upstream(&mut self, file: P<SourceFile>) -> bool {
        let name = file.file_name();
        name.contains(NODE_MODULES)
            && syntax::is_declaration_path(name)
            && file.is_declaration_file()
            && self.reader.origin_of(file).external
            && self.reader.marks_of(file).owner
    }

    fn scan_upstream_const(&mut self, node: P<Node>, concept: &str, scan: &mut Scan) {
        let Some(key) = key_of(node).filter(|_| self.reader.holds_value(node)) else {
            return;
        };
        let placed = self.upstream_concept_at(node, key, concept);
        let values = node.name().and_then(|name| {
            let t = self.reader.type_at(name);
            self.reader.finite_or_object_values_of(t)
        });
        if let Some(values) = values {
            scan.facts.owners.push(OwnerFacts {
                concept: placed.clone(),
                values: owned_values(&values),
                distinct_reason: None,
                derived_from: Vec::new(),
            });
            scan.owners.push(Rc::new(Owner {
                key,
                concept: concept.to_owned(),
                place: placed.place(),
                values,
            }));
        }
        scan.facts.concepts.push(placed);
    }

    fn scan_upstream_node(&mut self, node: P<Node>, scan: &mut Scan) {
        for annotation in self.reader.annotations_of(node).iter() {
            if annotation.concept.is_empty() {
                continue;
            }
            if is_declaration_const(node) {
                self.scan_upstream_const(node, &annotation.concept, scan);
            } else if is_module_type(node)
                && !self.reader.is_derived_type(node)
                && let Some(key) = key_of(node)
            {
                let placed = self.upstream_concept_at(node, key, &annotation.concept);
                scan.facts.concepts.push(placed);
            }
        }
    }

    pub fn scan_upstream(&mut self, file: P<SourceFile>, scan: &mut Scan) {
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

    pub fn owners_in(&mut self, file: P<SourceFile>) -> Vec<Rc<Owner>> {
        let mut scan = Scan::default();
        if file.is_declaration_file() {
            self.scan_upstream(file, &mut scan);
        } else if self.reader.marks_of(file).owner {
            self.scan_local(&nodes_in(file).annotatable, &mut scan);
        }
        scan.owners
    }

    fn raw_holder_at(&mut self, node: P<Node>) -> Option<Holder> {
        if node.kind() == Kind::InterfaceDeclaration {
            return None;
        }
        let concept = self.reader.concept_id_of(node)?;
        if !self.reader.is_eligible(node) {
            return None;
        }
        let values = self.reader.raw_values_of(node)?;
        let key = key_of(node)?;
        Some(Holder {
            concept: self.concept_at(node, key, &concept),
            values: owned_values(&values),
        })
    }

    fn candidate_at(&mut self, node: P<Node>) -> Option<Candidate> {
        let reason = self.reader.distinct_reason_of(node)?;
        let Holder { concept, values } = self.raw_holder_at(node)?;
        let is_const = node.kind() == Kind::VariableDeclaration;
        Some(Candidate {
            concept,
            values,
            kind: if is_const { "const" } else { "type" },
            reason,
        })
    }

    pub fn scan_distinct(&mut self, scan: &mut OwnerScan) {
        let files = Rc::clone(&self.files);
        for file in files.iter() {
            let marks = self.reader.marks_of(file.source);
            if marks.distinct {
                for node in module_declarations_in(file.source) {
                    scan.distinct_candidates.extend(self.candidate_at(node));
                }
                for &node in &file.nodes.annotatable {
                    if let Some(message) = self.reader.distinct_problem_of(node) {
                        let problem = self.scan_problem_at(node, message);
                        scan.problems.push(problem);
                    }
                }
            }
            if marks.owner && !file.is_test {
                for node in module_declarations_in(file.source) {
                    scan.value_holders.extend(self.raw_holder_at(node));
                }
            }
        }
    }

    pub fn scan_owners(&mut self) -> Scan {
        let mut scan = Scan::default();
        let program_files = self.reader.program.get_source_files();
        for &file in program_files {
            self.scan_upstream(file, &mut scan);
        }
        let files = Rc::clone(&self.files);
        for file in files.iter() {
            if self.reader.marks_of(file.source).owner {
                self.scan_local(&file.nodes.annotatable, &mut scan);
            }
        }
        self.scan_distinct(&mut scan.facts);
        scan
    }
}
