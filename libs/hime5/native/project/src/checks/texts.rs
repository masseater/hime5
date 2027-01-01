use hime5_facts::{SharedConstants, TextConstant};
use tsrs_ast::SourceFile;
use tsrs_core::P;

use super::shared::constants_of;
use crate::concepts::Project;
use crate::syntax::module_declarations_in;

pub fn constants_in(
    project: &mut Project<'_>,
    file: P<SourceFile>,
    shared: &SharedConstants,
) -> Vec<TextConstant> {
    let scope = project.scope_of(file);
    let mut found = Vec::new();
    for declaration in module_declarations_in(file) {
        if let Some(text) = project.reader.constant_text_of(declaration)
            && constants_of(shared, text, &scope).is_empty()
            && let Some(name) = declaration.name()
        {
            let concept = project.reader.concept_id_of(declaration);
            found.push(TextConstant {
                place: project.place_of(declaration),
                name: name.text().into(),
                concept: concept.map(Into::into),
                text: text.into(),
                is_distinct: project.reader.distinct_reason_of(declaration).is_some(),
            });
        }
    }
    found
}
