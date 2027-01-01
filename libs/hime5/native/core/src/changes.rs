use std::rc::Rc;

use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, Node, SourceFile};
use tsrs_core::P;

use crate::edits;
use crate::facts::{DerivedTag, MissingTag, Problem, TagChanges, Text};
use crate::ids::concept_id_of;
use crate::paths;
use crate::project::Project;
use crate::tags::{CONCEPT_TAG_RULE, has_split_blocks, module_declarations_in};

const SHARED_STATEMENT: &str =
    "the statement declares more than one constant, so one JSDoc block cannot name each of them";
const SPLIT_BLOCKS: &str = "its JSDoc tags are split across multiple blocks";
const NO_ID: &str = "its name gives no concept id";

fn shares_its_statement(declaration: P<Node>) -> bool {
    declaration.kind() == Kind::VariableDeclaration
        && declaration.parent().is_some_and(|list| {
            list.as_variable_declaration_list()
                .declarations
                .nodes()
                .len()
                > 1
        })
}

fn blocker_of(declaration: P<Node>, file: P<SourceFile>, concept: &str) -> Option<&'static str> {
    if shares_its_statement(declaration) {
        return Some(SHARED_STATEMENT);
    }
    if has_split_blocks(declaration, file) {
        return Some(SPLIT_BLOCKS);
    }
    concept.is_empty().then_some(NO_ID)
}

impl Project<'_> {
    pub fn concept_tag_problems_in(&mut self, file: P<SourceFile>) -> Vec<Problem> {
        let mut found = Vec::new();
        for declaration in module_declarations_in(file) {
            if let Some(message) = self.reader.tag_problem_of(declaration) {
                found.push(self.problem_at(declaration, CONCEPT_TAG_RULE, message));
            }
        }
        found
    }

    fn missing_tag_of(
        &mut self,
        declaration: P<Node>,
        file: P<SourceFile>,
        text: &Text,
    ) -> Option<MissingTag> {
        let name = declaration.name()?.text();
        let scope = self.scope_of(file);
        let module_path = paths::relative(&scope.directory, file.file_name());
        let package = scope
            .name
            .as_deref()
            .unwrap_or_else(|| paths::base_name(self.root));
        let concept = concept_id_of(package, &module_path, name).unwrap_or_default();
        let blocker = blocker_of(declaration, file, &concept);
        let fix = blocker
            .is_none()
            .then(|| edits::addition_of(declaration, file, &concept));
        let place = self.place_of(declaration);
        Some(MissingTag {
            file: place.file,
            line: place.line,
            column: place.column,
            fix,
            name: name.into(),
            concept,
            blocker,
            text: Text::clone(text),
        })
    }

    fn derived_tag_of(&mut self, declaration: P<Node>, file: P<SourceFile>) -> DerivedTag {
        let annotations = self.reader.annotations_of(declaration);
        let place = self.place_of(declaration);
        DerivedTag {
            file: place.file,
            line: place.line,
            column: place.column,
            fix: edits::removal_of(declaration, file, &annotations),
        }
    }

    pub fn tag_changes(&mut self, problems: &[Problem]) -> TagChanges {
        let reported: FxHashSet<Text> = problems
            .iter()
            .filter(|problem| problem.rule == CONCEPT_TAG_RULE)
            .map(|problem| Text::clone(&problem.file))
            .collect();
        let mut changes = TagChanges::default();
        if reported.is_empty() {
            return changes;
        }
        let files = Rc::clone(&self.files);
        for file in files.iter().map(|file| file.source) {
            if !reported.contains(&self.path_of(file)) {
                continue;
            }
            let mut text = None;
            for declaration in module_declarations_in(file) {
                if self.reader.lacks_tag(declaration) {
                    let text = text.get_or_insert_with(|| Text::from(file.text()));
                    changes
                        .missing
                        .extend(self.missing_tag_of(declaration, file, text));
                } else if self.reader.tags_derived_declaration(declaration) {
                    let derived = self.derived_tag_of(declaration, file);
                    changes.derived.push(derived);
                }
            }
        }
        changes
    }
}
