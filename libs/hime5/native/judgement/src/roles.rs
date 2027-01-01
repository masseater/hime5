use hime5_facts::{
    Concept, ConceptDetail, OwnedValue, Place, ReportFacts, SlotKind, Use, unique, words_of,
};
use rustc_hash::{FxHashMap, FxHashSet};
use serde::Serialize;

use super::clusters::{self, Member, as_text};

#[derive(Debug, Serialize)]
pub struct Site<'facts> {
    #[serde(flatten)]
    place: &'facts Place,
    #[serde(serialize_with = "as_text")]
    location: &'facts Place,
    #[serde(rename = "slotKind")]
    slot: SlotKind,
    #[serde(rename = "contextLabel")]
    label: Option<&'facts str>,
    #[serde(rename = "enclosingSymbol")]
    enclosing: Option<&'facts str>,
    expression: &'facts str,
}

#[derive(Debug, Serialize)]
pub struct MixedRoles<'facts> {
    #[serde(flatten)]
    pub member: Member<'facts>,
    pub value: &'facts OwnedValue,
    #[serde(rename = "slotKinds")]
    pub slots: Vec<SlotKind>,
    pub sites: Vec<Site<'facts>>,
}

impl MixedRoles<'_> {
    pub fn roles(&self) -> Vec<String> {
        let mut seen = FxHashSet::default();
        self.sites
            .iter()
            .filter(|site| seen.insert((site.slot, site.label)))
            .map(|site| {
                let label = site
                    .label
                    .map_or_else(String::new, |label| format!(" {label}"));
                format!("{}{label} ({})", site.slot, site.location)
            })
            .collect()
    }
}

impl<'facts> From<&'facts Use> for Site<'facts> {
    fn from(found: &'facts Use) -> Self {
        Site {
            place: &found.place,
            location: &found.place,
            slot: found.slot,
            label: found.label.as_deref(),
            enclosing: found.enclosing.as_deref(),
            expression: &found.expression,
        }
    }
}

fn uses_by_concept(facts: &[ReportFacts]) -> FxHashMap<&str, Vec<&Use>> {
    let mut seen = FxHashSet::default();
    let mut found: FxHashMap<&str, Vec<&Use>> = FxHashMap::default();
    for site in facts.iter().flat_map(|project| &project.uses) {
        if seen.insert(&site.place) {
            found.entry(&site.concept).or_default().push(site);
        }
    }
    for sites in found.values_mut() {
        sites.sort_by_key(|site| &site.place);
    }
    found
}

const fn has_role(slot: SlotKind) -> bool {
    matches!(
        slot,
        SlotKind::ElementAccess
            | SlotKind::BinaryOffset
            | SlotKind::Multiplicative
            | SlotKind::Comparison
    )
}

const fn names_a_role(site: &Use) -> bool {
    matches!(site.slot, SlotKind::CallArgument | SlotKind::PropertyValue)
}

fn share_a_word(left: &[String], right: &[String]) -> bool {
    left.iter().any(|word| right.contains(word))
}

fn takes_unrelated_names(concept: &Concept, sites: &[&Use]) -> bool {
    let mut own = words_of(&concept.name);
    own.extend(words_of(concept.id.rsplit('.').next().unwrap_or_default()));
    let labels = unique(
        sites
            .iter()
            .filter(|site| names_a_role(site))
            .filter_map(|site| site.label.as_deref()),
    );
    let foreign: Vec<_> = labels
        .into_iter()
        .map(words_of)
        .filter(|words| !words.is_empty() && !share_a_word(words, &own))
        .collect();
    foreign
        .iter()
        .any(|words| !foreign.iter().all(|other| share_a_word(words, other)))
}

pub fn mixed_roles(facts: &[ReportFacts]) -> Vec<MixedRoles<'_>> {
    let uses = uses_by_concept(facts);
    let mut seen = FxHashSet::default();
    let mut found: Vec<_> = facts
        .iter()
        .flat_map(|project| &project.concepts)
        .filter(|detail| seen.insert(&*detail.concept.key))
        .filter_map(
            |ConceptDetail {
                 concept, single, ..
             }| {
                let sites = uses.get(&*concept.id)?;
                let mut slots = unique(sites.iter().map(|site| site.slot));
                slots.sort_unstable();
                let roles = slots.iter().filter(|&&slot| has_role(slot)).count();
                (roles > 1 || takes_unrelated_names(concept, sites)).then_some(())?;
                Some(MixedRoles {
                    member: concept.into(),
                    value: single.as_ref()?,
                    slots,
                    sites: sites.iter().map(|&site| site.into()).collect(),
                })
            },
        )
        .collect();
    found.sort_by(|left, right| clusters::compare(&left.member, &right.member));
    found
}
