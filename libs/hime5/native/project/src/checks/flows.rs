use hime5_facts::is_subset;
use rustc_hash::FxHashMap;
use tsrs_ast::Node;
use tsrs_checker::Type;
use tsrs_core::P;

use super::sites::Site;
use crate::concepts::ProjectFile;
use crate::reader::{Reader, alias_declaration_of, vocabulary_of};
use crate::syntax::{self, source_file_of};

pub struct Flow {
    pub site: usize,
    pub target: String,
}

struct SiteFinder<'sites> {
    sites: &'sites [Site],
    within: FxHashMap<P<Node>, Option<usize>>,
}

impl<'sites> SiteFinder<'sites> {
    fn new(sites: &'sites [Site]) -> Self {
        Self {
            sites,
            within: FxHashMap::default(),
        }
    }

    fn site_within(&mut self, node: P<Node>) -> Option<usize> {
        let sites = self.sites;
        *self.within.entry(node).or_insert_with(|| {
            let file = source_file_of(node);
            let (start, end) = (syntax::start_of(node, file), syntax::end_of(node));
            sites
                .iter()
                .position(|site| site.file == file && start <= site.start && site.end <= end)
        })
    }

    fn alias_site(&mut self, t: P<Type>) -> Option<usize> {
        Reader::alias_of(t)
            .and_then(alias_declaration_of)
            .and_then(|node| self.site_within(node))
    }

    fn site_behind(&mut self, reader: &mut Reader<'_>, expression: P<Node>) -> Option<usize> {
        let t = reader.type_at(expression);
        self.alias_site(t).or_else(|| {
            let annotation = reader.annotation_at(expression)?;
            self.site_within(annotation)
                .or_else(|| self.alias_site(reader.type_from(annotation)))
        })
    }

    fn flow_of(&mut self, reader: &mut Reader<'_>, expression: P<Node>) -> Option<Flow> {
        let contextual = reader.contextual_type(expression)?;
        let vocabulary = vocabulary_of(contextual)?;
        let site = self.site_behind(reader, expression)?;
        if !is_subset(&self.sites[site].values, &vocabulary.values) {
            return None;
        }
        let target = reader
            .alias_target(contextual)
            .or_else(|| reader.slot_target(expression))?;
        Some(Flow { site, target })
    }
}

pub fn flows_in(reader: &mut Reader<'_>, files: &[ProjectFile], sites: &[Site]) -> Vec<Flow> {
    let mut finder = SiteFinder::new(sites);
    files
        .iter()
        .flat_map(|file| &file.nodes.flow_sources)
        .filter_map(|&expression| finder.flow_of(reader, expression))
        .collect()
}
