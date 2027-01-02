use super::names::OutsideNames;
use super::sites::sites_in;
use crate::concepts::{Lookup, Project, ProjectFile, Scan};
use crate::library::Libraries;
use hime5_facts::{ProjectFacts, SharedConstants, Text};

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
    let mut lookup = Lookup::new(&scan);
    let outcomes = super::outcomes::outcomes(project, &mut lookup, libraries, files, &sites);
    let literals = super::literals::free_literals(project, &lookup, files, &sites);
    let mut copies = super::literals::owned_literal_copies(project, &mut lookup, files);
    let mut names = OutsideNames::new(libraries);
    let mut problems = Vec::new();
    let mut tags = Vec::new();
    let mut constants = Vec::new();
    for file in files {
        copies.extend(super::shapes::copies_in(project, libraries, file));
        if !file.is_test {
            copies.extend(names.copies_in(project, file));
            copies.extend(super::shared::copies_in(project, file, shared));
            constants.extend(super::texts::constants_in(project, file.source));
        }
        problems.extend(super::renames::problems_in(project, file));
        tags.extend(super::tags::tag_problems_in(project, file));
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
