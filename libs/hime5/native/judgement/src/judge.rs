use hime5_facts::paths::is_test_path;
use hime5_facts::{ProjectFacts, Rule, TagFix, Text, ValueSite};
use rustc_hash::FxHashSet;

use super::finding::{self, Finding, Restated};
use super::names::RepositoryNames;
use super::overlaps::settle;
use super::scan::Scan;
use super::settled::Settled;
use super::texts::settle_texts;
use super::wholes::Wholes;
use super::{concept_names, duplicates, lists, tag_fixes};

#[derive(Debug)]
pub struct Judgement<'facts> {
    pub findings: Vec<Finding<'facts>>,
    pub restated: Vec<Restated<'facts>>,
}

fn unique_sites(sites: Vec<&ValueSite>) -> Vec<&ValueSite> {
    let mut seen: FxHashSet<(&Text, u32)> = FxHashSet::default();
    sites
        .into_iter()
        .filter(|site| seen.insert((&site.place.file, site.start)))
        .collect()
}

pub fn judge<'facts>(
    reported: &'facts [Rule],
    facts: &'facts [ProjectFacts],
    scan: &Scan<'facts>,
    names: &RepositoryNames<'_>,
) -> Judgement<'facts> {
    let scanned = facts
        .iter()
        .flat_map(|project| &project.owner_scan.problems);
    let found = facts.iter().flat_map(|project| &project.problems);
    let mut findings: Vec<Finding<'facts>> = scanned.chain(found).map(Finding::from).collect();
    let mut settled = Settled::new(reported);
    let sites = unique_sites(settle(&scan.owners, facts, &mut settled));
    let mut copied = FxHashSet::default();
    for (site, finding) in duplicates::findings(&sites) {
        copied.insert(&site.place);
        settled.add_site(site, finding);
    }
    for (site, finding) in lists::findings(&sites, facts, names, &copied) {
        settled.add_site_copy(site, finding);
    }
    for copy in facts.iter().flat_map(|project| &project.copies) {
        settled.add_copy(copy.declared.as_ref(), Finding::from(&copy.problem));
    }
    settle_texts(facts, &mut settled);
    let tags = facts.iter().flat_map(|project| &project.tags);
    findings.extend(
        tags.filter(|problem| {
            !(matches!(problem.fix, TagFix::Missing(_)) && settled.is_copy(&problem.place))
        })
        .map(Finding::from),
    );
    findings.extend(scan.findings());
    findings.extend(concept_names::findings(&scan.concepts));
    findings.extend(settled.findings);
    finding::sort(&mut findings);
    let wholes = Wholes::new(facts);
    tag_fixes::attach(facts, &wholes, &mut findings);
    let mut restated = settled.restated;
    restated.extend(wholes.parts(&scan.owners));
    restated.retain(|Restated { finding, .. }| !is_test_path(&finding.place.file));
    restated.sort_by(|left, right| finding::compare(&left.finding, &right.finding));
    restated.dedup_by(|next, kept| finding::are_same(&next.finding, &kept.finding));
    Judgement { findings, restated }
}
