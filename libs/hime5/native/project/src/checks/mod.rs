mod changes;
mod edits;
mod literals;
mod names;
mod outcomes;
mod shapes;

use hime5_facts::{ProjectFacts, Text};

use self::names::OutsideNames;
use crate::concepts::{Lookup, Project, ProjectFile, Scan, sites_in};
use crate::library::Libraries;

const CANDIDATE_LIMIT: usize = 3;

fn list_candidates(candidates: &[String]) -> String {
    let shown = candidates[..candidates.len().min(CANDIDATE_LIMIT)].join(", ");
    if candidates.len() > CANDIDATE_LIMIT {
        return format!("{shown} and {} more", candidates.len() - CANDIDATE_LIMIT);
    }
    shown
}

pub fn facts_of(
    project: &mut Project<'_>,
    files: &[ProjectFile],
    scan: Scan,
    libraries: &Libraries<'_>,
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
    let mut tags = Vec::new();
    for file in files {
        problems.extend(shapes::problems_in(project, libraries, file));
        if !file.is_test {
            problems.extend(names.problems_in(project, file));
        }
        tags.extend(changes::tag_problems_in(project, file.source));
    }
    ProjectFacts {
        files: read,
        owner_scan: scan.facts,
        problems,
        tags,
        sites: outcomes,
        literals,
    }
}
