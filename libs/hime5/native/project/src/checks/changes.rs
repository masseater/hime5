use hime5_facts::{SharedConstants, TagChange, TagProblem};
use tsrs_ast::{Kind, Node, SourceFile};
use tsrs_core::P;

use super::edits;
use super::shared::constants_of;
use crate::concepts::{Project, ProjectFile};
use crate::reader::{Blocker, TagFault};
use crate::syntax::module_declarations_in;

fn change_of(
    project: &mut Project<'_>,
    declaration: P<Node>,
    file: P<SourceFile>,
    fault: TagFault,
) -> Option<TagChange> {
    match fault {
        TagFault::Missing(None) => {
            let concept = project.proposed_id_of(file, declaration.name()?.text())?;
            let fix = edits::addition_of(declaration, file, &concept);
            Some(TagChange::Add { concept, fix })
        }
        TagFault::Derived => {
            let annotations = project.reader.annotations_of(declaration);
            edits::removal_of(declaration, file, &annotations).map(TagChange::Remove)
        }
        TagFault::Missing(Some(_))
        | TagFault::SplitBlocks
        | TagFault::SeveralIds
        | TagFault::Described => None,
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
            let fault = match fault {
                TagFault::Missing(None) if edits::reads_a_tag_as_text(declaration, file) => {
                    TagFault::Missing(Some(Blocker::OpenText))
                }
                found => found,
            };
            let is_missing = matches!(fault, TagFault::Missing(_));
            let text = project.reader.constant_text_of(declaration);
            if is_missing
                && !is_test
                && text.is_some_and(|text| !constants_of(shared, text, &scope).is_empty())
            {
                continue;
            }
            let is_const = declaration.kind() == Kind::VariableDeclaration;
            found.push(TagProblem {
                place: project.place_of(declaration),
                message: fault.message(name.text(), is_const),
                is_missing,
                change: change_of(project, declaration, file, fault),
            });
        }
    }
    found
}
