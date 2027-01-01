use hime5_facts::{Naming, Place, ValueSite};
use rustc_hash::FxHashSet;

use super::finding::{Finding, Restated};

#[derive(Debug, Default)]
pub struct Settled<'facts> {
    pub findings: Vec<Finding<'facts>>,
    pub restated: Vec<Restated<'facts>>,
    copies: FxHashSet<&'facts Place>,
}

impl<'facts> Settled<'facts> {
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
        self.copies.extend(declaration);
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
