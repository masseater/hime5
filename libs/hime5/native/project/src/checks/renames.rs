use hime5_facts::{Problem, Rule};

use crate::concepts::{Project, ProjectFile};

pub fn problems_in(project: &mut Project<'_>, file: &ProjectFile) -> Vec<Problem> {
    let mut found = Vec::new();
    for &node in &file.nodes.shapes {
        if let Some(renamed) = project.reader.renamed_by(node)
            && let Some(name) = node.name()
        {
            let original = tsrs_scanner::get_text_of_node(renamed);
            let name = name.text();
            let message = format!(
                "{name} only gives {original} another name. Write {original} where {name} is used, and remove {name}."
            );
            found.push(project.problem_at(node, Rule::RenamedType, message));
        }
    }
    found
}
