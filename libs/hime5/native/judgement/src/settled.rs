use hime5_facts::{Naming, Place, Rule, ValueSite};
use rustc_hash::FxHashSet;

use super::finding::{Finding, Restated};

#[derive(Debug)]
pub struct Settled<'facts> {
    reported: &'facts [Rule],
    pub findings: Vec<Finding<'facts>>,
    pub restated: Vec<Restated<'facts>>,
    copies: FxHashSet<&'facts Place>,
}

impl<'facts> Settled<'facts> {
    pub fn new(reported: &'facts [Rule]) -> Self {
        Self {
            reported,
            findings: Vec::new(),
            restated: Vec::new(),
            copies: FxHashSet::default(),
        }
    }

    pub fn add(
        &mut self,
        own_id: Option<&'facts str>,
        declaration: Option<&'facts Place>,
        finding: Finding<'facts>,
    ) {
        if let Some(id) = own_id {
            self.restated.push(Restated::new(id, finding));
        } else {
            self.add_copy(declaration, finding.or_another_concept());
        }
    }

    pub fn add_copy(&mut self, declaration: Option<&'facts Place>, finding: Finding<'facts>) {
        if self.reported.is_empty() || self.reported.contains(&finding.rule) {
            self.copies.extend(declaration);
        }
        self.findings.push(finding);
    }

    pub fn add_site(&mut self, site: &'facts ValueSite, finding: Finding<'facts>) {
        let own_id = match &site.naming {
            Naming::Concept(id) => Some(&**id),
            Naming::Untagged | Naming::Tagged(_) => None,
        };
        self.add(own_id, declaration_of(site), finding);
    }

    pub fn add_site_copy(&mut self, site: &'facts ValueSite, finding: Finding<'facts>) {
        self.add_copy(declaration_of(site), finding);
    }

    pub fn is_copy(&self, place: &Place) -> bool {
        self.copies.contains(place)
    }
}

fn declaration_of(site: &ValueSite) -> Option<&Place> {
    site.declared.as_ref().map(|declared| &declared.place)
}
