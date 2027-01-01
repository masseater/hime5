use hime5_facts::{ACROSS_PACKAGES, OwnedValue, Rule, Value, ValueSite};
use rustc_hash::FxHashMap;

use super::finding::Finding;
use super::overlaps::describe;

fn values_in_order(site: &ValueSite) -> Vec<Value<'_>> {
    let mut values: Vec<Value<'_>> = site.values.iter().map(OwnedValue::borrowed).collect();
    values.sort_unstable();
    values
}

fn finding<'facts>(
    site: &'facts ValueSite,
    group: &[&ValueSite],
) -> Option<(&'facts ValueSite, Finding<'facts>)> {
    let related: Vec<String> = group
        .iter()
        .filter(|other| !std::ptr::eq(**other, site))
        .map(|other| other.place.line_text())
        .collect();
    (!related.is_empty()).then(|| {
        let message = format!(
            "The values {} are also declared at {}. Register one owner with /** @hime5 <concept> */ and derive the others from it. {ACROSS_PACKAGES}",
            describe(&site.values),
            related.join(", ")
        );
        (
            site,
            Finding::new(&site.place, Rule::DuplicateValueSet, message),
        )
    })
}

pub fn findings<'facts>(sites: &[&'facts ValueSite]) -> Vec<(&'facts ValueSite, Finding<'facts>)> {
    let mut groups: FxHashMap<Vec<Value<'facts>>, Vec<&'facts ValueSite>> = FxHashMap::default();
    for site in sites {
        groups.entry(values_in_order(site)).or_default().push(site);
    }
    groups
        .values()
        .flat_map(|group| {
            let copies = group.iter().filter(|site| !site.is_concept);
            copies.filter_map(|site| finding(site, group))
        })
        .collect()
}
