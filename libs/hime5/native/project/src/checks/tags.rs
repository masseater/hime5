use hime5_facts::{NewTag, SharedConstants, TagFix, TagProblem};
use tsrs_ast::{Kind, Node, SourceFile};
use tsrs_core::P;

use super::edits;
use super::shared::constants_of;
use crate::concepts::{Project, ProjectFile};
use crate::reader::Reader;
use crate::syntax::{has_split_blocks, module_declarations_in, source_file_of};

#[derive(Clone, Copy, Debug)]
enum Blocker {
    SharedStatement,
    SplitBlocks,
    OpenText,
}

#[derive(Clone, Copy, Debug)]
enum TagFault {
    Missing(Option<Blocker>),
    Derived,
    Callable,
    SplitBlocks,
    SeveralIds,
    Described,
}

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

fn blocker_of(declaration: P<Node>) -> Option<Blocker> {
    let file = source_file_of(declaration);
    if shares_its_statement(declaration) {
        Some(Blocker::SharedStatement)
    } else if has_split_blocks(declaration, file) {
        Some(Blocker::SplitBlocks)
    } else {
        edits::reads_a_tag_as_text(declaration, file).then_some(Blocker::OpenText)
    }
}

impl TagFault {
    fn message(self, name: &str, is_const: bool) -> String {
        match self {
            Self::Missing(blocker) => {
                let missing = if is_const {
                    "holds a value, so it names a concept."
                } else {
                    "is a type that no value derives, so it names a concept of its own."
                };
                let advice = match blocker {
                    None => "Write /** @hime5 <concept-id> */ on the line above it.",
                    Some(Blocker::SharedStatement) => {
                        "Its statement declares more than one constant, so one JSDoc block cannot name each of them. Declare it in a statement of its own, and write /** @hime5 <concept-id> */ on the line above it."
                    }
                    Some(Blocker::SplitBlocks) => {
                        "Its JSDoc is split across multiple blocks. Put everything in a single JSDoc block, with @hime5 <concept-id> on a line of its own."
                    }
                    Some(Blocker::OpenText) => {
                        "Its JSDoc leaves a code fence or an inline tag open, so a tag below it is read as text. Close it, and write @hime5 <concept-id> on a line of its own in the same block."
                    }
                };
                format!("{name} {missing} {advice}")
            }
            Self::Derived => {
                let kind = if is_const { "constant" } else { "type" };
                format!(
                    "{name} is derived from an existing concept or library type, so it does not define a new concept. Remove the @hime5 tag from the {kind}."
                )
            }
            Self::Callable => format!(
                "{name} holds a function or a class, so it is not a concept. Remove the @hime5 tag from the constant."
            ),
            Self::SplitBlocks => format!(
                "The JSDoc tags of {name} are split across multiple blocks. Put all tags in a single JSDoc block, one tag per line."
            ),
            Self::SeveralIds => format!(
                "{name} has more than one @hime5 tag, so it names more than one concept. Keep one id."
            ),
            Self::Described => format!(
                "The concept tag of {name} has a description. Write /** @hime5 <concept-id> */ with nothing after the id, and let the id name what the value means."
            ),
        }
    }
}

impl Reader<'_> {
    fn format_fault_of(&mut self, declaration: P<Node>) -> Option<TagFault> {
        if has_split_blocks(declaration, source_file_of(declaration)) {
            return Some(TagFault::SplitBlocks);
        }
        let tags = self.tags_of(declaration);
        if tags.len() > 1 {
            return Some(TagFault::SeveralIds);
        }
        tags.iter()
            .any(|tag| tag.described)
            .then_some(TagFault::Described)
    }

    fn tag_fault_of(&mut self, declaration: P<Node>) -> Option<TagFault> {
        let is_const = declaration.kind() == Kind::VariableDeclaration;
        if self.renamed_by(declaration).is_some() {
            return None;
        }
        let is_untagged = self.tags_of(declaration).is_empty();
        if is_const && !self.holds_value(declaration) {
            return (!is_untagged).then_some(TagFault::Callable);
        }
        if self.is_eligible(declaration) {
            if is_untagged {
                return Some(TagFault::Missing(blocker_of(declaration)));
            }
            return self.format_fault_of(declaration);
        }
        if is_const && self.is_contracted(declaration) && !self.is_derived_value(declaration) {
            return self.format_fault_of(declaration);
        }
        (!is_untagged).then_some(TagFault::Derived)
    }
}

fn fix_of(
    project: &mut Project<'_>,
    declaration: P<Node>,
    file: P<SourceFile>,
    fault: TagFault,
) -> TagFix {
    match fault {
        TagFault::Missing(None) => {
            let name = declaration.name().map(|name| name.text());
            let concept = name.and_then(|name| project.proposed_id_of(file, name));
            TagFix::Missing(concept.map(|concept| NewTag {
                fix: edits::addition_of(declaration, file, &concept),
                concept,
            }))
        }
        TagFault::Missing(Some(_)) => TagFix::Missing(None),
        TagFault::Derived | TagFault::Callable => {
            let tags = project.reader.tags_of(declaration);
            TagFix::Written(edits::removal_of(declaration, file, &tags))
        }
        TagFault::SplitBlocks | TagFault::SeveralIds | TagFault::Described => TagFix::Written(None),
    }
}

pub fn tag_problems_in(
    project: &mut Project<'_>,
    file: &ProjectFile,
    shared: &SharedConstants,
) -> Vec<TagProblem> {
    let ProjectFile {
        source: file,
        is_test,
        ..
    } = *file;
    let scope = project.scope_of(file);
    let mut found = Vec::new();
    for declaration in module_declarations_in(file) {
        if let Some(fault) = project.reader.tag_fault_of(declaration)
            && let Some(name) = declaration.name()
        {
            let text = project.reader.constant_text_of(declaration);
            if matches!(fault, TagFault::Missing(_))
                && !is_test
                && text.is_some_and(|text| !constants_of(shared, text, &scope).is_empty())
            {
                continue;
            }
            let is_const = declaration.kind() == Kind::VariableDeclaration;
            found.push(TagProblem {
                place: project.place_of(declaration),
                message: fault.message(name.text(), is_const),
                fix: fix_of(project, declaration, file, fault),
            });
        }
    }
    found
}
