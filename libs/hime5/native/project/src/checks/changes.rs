use hime5_facts::{Blocker, MissingTag, NewTag, Place, TagChange, TagProblem, Text};
use tsrs_ast::{Kind, Node, SourceFile};
use tsrs_core::P;

use super::edits;
use crate::concepts::Project;
use crate::reader::TagFault;
use crate::syntax::{has_split_blocks, module_declarations_in, source_file_of};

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

fn new_tag_of(
    declaration: P<Node>,
    file: P<SourceFile>,
    concept: Option<String>,
) -> Result<NewTag, Blocker> {
    if shares_its_statement(declaration) {
        return Err(Blocker::SharedStatement(concept));
    }
    if has_split_blocks(declaration, file) {
        return Err(Blocker::SplitBlocks(concept));
    }
    let concept = concept.ok_or(Blocker::NoId)?;
    Ok(NewTag {
        fix: edits::addition_of(declaration, file, &concept),
        concept,
    })
}

fn change_of(
    project: &mut Project<'_>,
    declaration: P<Node>,
    fault: TagFault,
    place: &Place,
    text: &mut Option<Text>,
) -> Option<TagChange> {
    let file = source_file_of(declaration);
    match fault {
        TagFault::Missing => {
            let name = declaration.name()?.text();
            let concept = project.proposed_id_of(file, name);
            Some(TagChange::Add(MissingTag {
                place: place.clone(),
                name: name.into(),
                text: Text::clone(text.get_or_insert_with(|| file.text().into())),
                tag: new_tag_of(declaration, file, concept),
            }))
        }
        TagFault::Derived => {
            let annotations = project.reader.annotations_of(declaration);
            edits::removal_of(declaration, file, &annotations).map(TagChange::Remove)
        }
        TagFault::SplitBlocks | TagFault::SeveralIds | TagFault::Described => None,
    }
}

pub fn tag_problems_in(project: &mut Project<'_>, file: P<SourceFile>) -> Vec<TagProblem> {
    let mut text = None;
    let mut found = Vec::new();
    for declaration in module_declarations_in(file) {
        if let Some(fault) = project.reader.tag_fault_of(declaration)
            && let Some(name) = declaration.name()
        {
            let is_const = declaration.kind() == Kind::VariableDeclaration;
            let place = project.place_of(declaration);
            found.push(TagProblem {
                message: fault.message(name.text(), is_const),
                change: change_of(project, declaration, fault, &place, &mut text),
                place,
            });
        }
    }
    found
}
