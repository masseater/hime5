use hime5_facts::paths::is_test_path;
use hime5_facts::{
    ACROSS_PACKAGES, Naming, Place, Rule, Value, ValueSite, describe_values, has_text, is_subset,
};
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
            .filter(|other| !std::ptr::eq(*other, site))
    };
    let tagged = others().find_map(|other| match &other.naming {
        Naming::Concept(id) => Some(format!("{id} at {}", other.place.line_text())),
        Naming::Untagged | Naming::Tagged(_) => None,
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

fn is_part(site: &ValueSite, whole: &ValueSite) -> bool {
    whole.values.len() > site.values.len()
        && !is_test_path(&whole.place.file)
        && is_subset(&site.values, &whole.values)
}

pub fn wholes<'facts>(sites: &[&'facts ValueSite]) -> FxHashMap<&'facts Place, &'facts Place> {
    sites
        .iter()
        .filter(|site| has_text(&site.values))
        .filter_map(|site| {
            let declared = site.declared.as_ref()?;
            let whole = sites.iter().find(|whole| is_part(site, whole))?;
            Some((&declared.place, &whole.place))
        })
        .collect()
}
