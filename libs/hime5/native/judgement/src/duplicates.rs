use hime5_facts::paths::is_test_path;
use hime5_facts::{ACROSS_PACKAGES, Naming, Rule, Value, ValueSite, describe_values};
use rustc_hash::FxHashMap;

use super::finding::Finding;

fn values_in_order(site: &ValueSite) -> Vec<Value<'_>> {
    let mut values: Vec<Value<'_>> = site.values.iter().map(Value::from).collect();
    values.sort_unstable();
    values
}

fn finding<'facts>(
    site: &'facts ValueSite,
    group: &[&ValueSite],
) -> Option<(&'facts ValueSite, Finding<'facts>)> {
    let others = || {
        group
            .iter()
            .copied()
            .filter(|other| !std::ptr::eq(*other, site) && !other.is_built_from(site))
    };
    let tagged = others().find_map(|other| match &other.naming {
        Naming::Concept(id)
            if is_test_path(&site.place.file) || !is_test_path(&other.place.file) =>
        {
            Some(format!("{id} at {}", other.place.line_text()))
        }
        _ => None,
    });
    let values = describe_values(&site.values);
    let message = if let Some(tagged) = tagged {
        format!(
            "The values {values} are the values of {tagged}. Derive this set from it instead of writing the values again. {ACROSS_PACKAGES}"
        )
    } else {
        let places: Vec<String> = others().map(|other| other.place.line_text()).collect();
        if places.is_empty() {
            return None;
        }
        format!(
            "The values {values} are also declared at {}. Register one owner with /** @hime5 <concept> */ and derive the others from it. {ACROSS_PACKAGES}",
            places.join(", ")
        )
    };
    Some((
        site,
        Finding::new(&site.place, Rule::DuplicateValueSet, message),
    ))
}

pub fn findings<'facts>(sites: &[&'facts ValueSite]) -> Vec<(&'facts ValueSite, Finding<'facts>)> {
    let mut groups: FxHashMap<Vec<Value<'facts>>, Vec<&'facts ValueSite>> = FxHashMap::default();
    for site in sites {
        groups.entry(values_in_order(site)).or_default().push(site);
    }
    groups
        .values()
        .flat_map(|group| {
            let copies = group.iter().filter(|site| !site.naming.is_concept());
            copies.filter_map(|site| finding(site, group))
        })
        .collect()
}
