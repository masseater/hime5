mod edits;
mod flows;
mod literals;
mod names;
mod outcomes;
mod renames;
mod shapes;
mod shared;
mod sites;
mod tags;
mod texts;

use hime5_facts::{CopyProblem, Problem, ProjectFacts, SharedConstants, Text};

use tsrs_ast::Node;
use tsrs_core::P;

use self::names::OutsideNames;
use self::sites::sites_in;
use crate::concepts::{Lookup, Project, ProjectFile, Scan};
use crate::library::Libraries;

const CANDIDATE_LIMIT: usize = 3;

fn list_candidates(candidates: &[String]) -> String {
    let shown = candidates[..candidates.len().min(CANDIDATE_LIMIT)].join(", ");
    if candidates.len() > CANDIDATE_LIMIT {
        return format!("{shown} and {} more", candidates.len() - CANDIDATE_LIMIT);
    }
    shown
}

fn copy_of(
    project: &mut Project<'_>,
    problem: Problem,
    declaration: Option<P<Node>>,
) -> CopyProblem {
    CopyProblem {
        problem,
        declared: declaration.map(|found| project.place_of(found)),
    }
}

pub fn facts_of(
    project: &mut Project<'_>,
    files: &[ProjectFile],
    scan: Scan,
    libraries: &Libraries<'_>,
    shared: &SharedConstants,
) -> ProjectFacts {
    let read: Vec<Text> = files
        .iter()
        .map(|file| project.path_of(file.source))
        .collect();
    let sites = sites_in(&mut project.reader, files);
    let mut lookup = Lookup::new(&scan.owners);
    let outcomes = outcomes::outcomes(project, &mut lookup, libraries, files, &sites);
    let literals = literals::free_literals(project, &lookup, files, &sites);
    let mut problems = literals::owned_literal_problems(project, &mut lookup, files);
    let mut names = OutsideNames::new(libraries);
    let mut copies = Vec::new();
    let mut tags = Vec::new();
    let mut constants = Vec::new();
    for file in files {
        copies.extend(shapes::copies_in(project, libraries, file));
        if !file.is_test {
            copies.extend(names.copies_in(project, file));
            problems.extend(shared::problems_in(project, file, shared));
            constants.extend(texts::constants_in(project, file.source, shared));
        }
        problems.extend(renames::problems_in(project, file));
        tags.extend(tags::tag_problems_in(project, file, shared));
    }
    ProjectFacts {
        files: read,
        owner_scan: scan.facts,
        problems,
        copies,
        tags,
        sites: outcomes,
        texts: constants,
        literals,
    }
}
