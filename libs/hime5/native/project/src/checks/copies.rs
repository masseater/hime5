use hime5_facts::{CopyProblem, Problem};
use tsrs_ast::Node;
use tsrs_core::P;

use crate::concepts::Project;

const CANDIDATE_LIMIT: usize = 3;

pub fn list_candidates(candidates: &[String]) -> String {
    let shown = candidates[..candidates.len().min(CANDIDATE_LIMIT)].join(", ");
    if candidates.len() > CANDIDATE_LIMIT {
        return format!("{shown} and {} more", candidates.len() - CANDIDATE_LIMIT);
    }
    shown
}

pub fn copy_of(
    project: &mut Project<'_>,
    problem: Problem,
    declaration: Option<P<Node>>,
) -> CopyProblem {
    CopyProblem {
        problem,
        declared: declaration.map(|found| project.place_of(found)),
    }
}
