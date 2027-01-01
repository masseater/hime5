use hime5_facts::{ACROSS_PACKAGES, OwnedValue, Rule, Unowned, Value, has_text};
use rustc_hash::FxHashMap;

use super::finding::Finding;
use super::overlaps::describe;

fn values_in_order(site: &Unowned) -> Vec<Value<'_>> {
    let mut values: Vec<Value<'_>> = site.values.iter().map(OwnedValue::borrowed).collect();
    values.sort_unstable();
    values
}

fn name_different_concepts(site: &Unowned, other: &Unowned) -> bool {
    site.concept.is_some() && other.concept.is_some() && site.concept != other.concept
}

fn finding<'facts>(site: &'facts Unowned, group: &[&Unowned]) -> Option<Finding<'facts>> {
    let is_text = has_text(site.values.iter().map(OwnedValue::borrowed));
    let related: Vec<String> = group
        .iter()
        .filter(|other| !std::ptr::eq(**other, site))
        .filter(|other| is_text || !name_different_concepts(site, other))
        .map(|other| other.place.line_text())
        .collect();
    (!related.is_empty()).then(|| {
        let message = format!(
            "The values {} are also declared at {}. Register one owner with /** @hime5 <concept> */ and derive the others from it. {ACROSS_PACKAGES}",
            describe(&site.values),
            related.join(", ")
        );
        Finding::new(&site.place, Rule::DuplicateValueSet, message)
    })
}

pub fn findings<'facts>(sites: &[&'facts Unowned]) -> Vec<Finding<'facts>> {
    let mut groups: FxHashMap<Vec<Value<'facts>>, Vec<&'facts Unowned>> = FxHashMap::default();
    for site in sites {
        groups.entry(values_in_order(site)).or_default().push(site);
    }
    groups
        .values()
        .flat_map(|group| group.iter().filter_map(|site| finding(site, group)))
        .collect()
}
