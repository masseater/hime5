use std::rc::Rc;

use rustc_hash::FxHashMap;
use tsrs_ast::{Kind, Node, Symbol};
use tsrs_checker::Type;
use tsrs_core::P;

use crate::project::Project;
use crate::reader::Reader;
use crate::sites::Site;
use crate::slots::annotation_of;
use crate::syntax::{self, source_file_of};
use crate::value::is_subset;

const MODULE_PREFIX: &str = "\".";

pub struct Flow {
    pub site: usize,
    pub target: String,
}

fn without_module_prefix(name: &str) -> &str {
    if !name.starts_with('"') {
        return name;
    }
    name.split_once(MODULE_PREFIX)
        .map_or(name, |(_, after)| after)
}

fn is_named_container(node: P<Node>) -> bool {
    tsrs_ast::is_function_like(node)
        || matches!(
            node.kind(),
            Kind::InterfaceDeclaration | Kind::ClassDeclaration
        )
}

fn name_text_of(declaration: P<Node>) -> Option<String> {
    tsrs_ast::get_name_of_declaration(declaration).map(tsrs_scanner::get_text_of_node)
}

pub fn package_of_node(node: P<Node>) -> &'static str {
    syntax::package_of(source_file_of(node).get().file_name())
}

pub fn describe_slot(slot: P<Node>) -> String {
    let owner = slot
        .parent()
        .filter(|&parent| is_named_container(parent))
        .and_then(name_text_of)
        .map_or_else(String::new, |name| format!(" of {name}"));
    let name = name_text_of(slot).unwrap_or_else(|| "value".to_owned());
    format!("{name}{owner} from {}", package_of_node(slot))
}

pub fn alias_declaration_of(alias: P<Symbol>) -> Option<P<Node>> {
    alias
        .declarations()
        .iter()
        .copied()
        .find(|declaration| declaration.kind() == Kind::TypeAliasDeclaration)
}

impl Reader<'_> {
    fn alias_target(&mut self, t: P<Type>) -> Option<String> {
        let alias = Self::alias_of(t)?;
        let declaration = alias
            .declarations()
            .iter()
            .copied()
            .find(|&declaration| self.is_external(declaration))?;
        let name = self.checker.get_fully_qualified_name_exported(alias);
        Some(format!(
            "{} from {}",
            without_module_prefix(&name),
            package_of_node(declaration)
        ))
    }

    pub fn external_slot_of(&mut self, expression: P<Node>) -> Option<P<Node>> {
        self.slot_of(expression)
            .filter(|&slot| self.is_external(slot))
    }

    fn slot_target(&mut self, expression: P<Node>) -> Option<String> {
        let slot = self.external_slot_of(expression)?;
        let t = self.type_at(slot);
        self.vocabulary_of(t).map(|_| describe_slot(slot))
    }

    pub fn annotation_at(&mut self, expression: P<Node>) -> Option<P<Node>> {
        self.symbol_at(expression)?
            .value_declaration()
            .and_then(annotation_of)
    }
}

pub struct SiteFinder<'sites> {
    sites: &'sites [Site],
    within: FxHashMap<P<Node>, Option<usize>>,
}

impl<'sites> SiteFinder<'sites> {
    pub fn new(sites: &'sites [Site]) -> Self {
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
        let vocabulary = reader.vocabulary_of(contextual)?;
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

impl Project<'_> {
    pub fn flows(&mut self, sites: &[Site]) -> Vec<Flow> {
        let mut finder = SiteFinder::new(sites);
        let files = Rc::clone(&self.files);
        files
            .iter()
            .flat_map(|file| &file.nodes.flow_sources)
            .filter_map(|&expression| finder.flow_of(&mut self.reader, expression))
            .collect()
    }
}
