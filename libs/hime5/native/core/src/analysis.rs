use std::cell::OnceCell;
use std::rc::Rc;

use tsrs_ast::{Node, SourceFile};
use tsrs_core::P;

use crate::facts::{ProjectFacts, Text};
use crate::flows::Flow;
use crate::library::Libraries;
use crate::lookup::Lookup;
use crate::names::OutsideNames;
use crate::owners::Scan;
use crate::project::Project;
use crate::sites::Site;
use crate::syntax;

pub struct Analysis<'project, 'checker, 'load> {
    pub project: &'project mut Project<'checker>,
    pub lookup: Lookup,
    pub libraries: &'project Libraries<'load>,
    pub sites: Vec<Site>,
    pub flows: OnceCell<Vec<Flow>>,
    pub names: OutsideNames<'project, 'load>,
}

#[derive(Default)]
pub struct Spans {
    spans: Vec<(u32, u32)>,
}

impl Spans {
    pub fn add(&mut self, node: P<Node>, file: P<SourceFile>) {
        self.spans
            .push((syntax::start_of(node, file), syntax::end_of(node)));
    }

    pub fn contain(&self, node: P<Node>, file: P<SourceFile>) -> bool {
        if self.spans.is_empty() {
            return false;
        }
        let (start, end) = (syntax::start_of(node, file), syntax::end_of(node));
        self.spans
            .iter()
            .any(|&(from, to)| from <= start && end <= to)
    }
}

pub fn facts_of(project: &mut Project<'_>, scan: Scan, libraries: &Libraries<'_>) -> ProjectFacts {
    let files: Vec<Text> = Rc::clone(&project.files)
        .iter()
        .map(|file| project.path_of(file.source))
        .collect();
    let sites = project.sites();
    let mut analysis = Analysis {
        lookup: Lookup::new(&scan.owners),
        project,
        libraries,
        sites,
        flows: OnceCell::new(),
        names: OutsideNames::new(libraries),
    };
    let outcomes = analysis.outcomes();
    let literals = analysis.free_literals(&scan.owners);
    let mut problems = analysis.owned_literal_problems();
    analysis.add_file_problems(&mut problems);
    let tag_changes = analysis.project.tag_changes(&problems);
    ProjectFacts {
        files,
        owner_scan: scan.facts,
        problems,
        sites: outcomes,
        literals,
        tag_changes,
    }
}

impl Analysis<'_, '_, '_> {
    fn add_file_problems(&mut self, problems: &mut Vec<crate::facts::Problem>) {
        let files = Rc::clone(&self.project.files);
        for file in files.iter() {
            problems.extend(self.shape_problems_in(file));
            if !file.is_test {
                problems.extend(self.names.problems_in(self.project, file));
            }
            problems.extend(self.project.concept_tag_problems_in(file.source));
        }
    }
}
