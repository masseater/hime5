use hime5_facts::{
    Concept, ConceptDetail, OwnedValue, Place, ReportFacts, Role, Use, unique, words_of,
};
use rustc_hash::{FxHashMap, FxHashSet};
use serde::Serialize;

use super::member::{Member, as_text, by_id_and_place};

#[derive(Debug, Serialize)]
pub struct UseEntry<'facts> {
    #[serde(serialize_with = "as_text")]
    location: &'facts Place,
    #[serde(rename = "slotKind")]
    role: Role,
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
    pub roles: Vec<Role>,
    #[serde(rename = "sites")]
    pub uses: Vec<UseEntry<'facts>>,
}

impl MixedRoles<'_> {
    pub fn described_roles(&self) -> Vec<String> {
        let mut seen = FxHashSet::default();
        self.uses
            .iter()
            .filter(|found| seen.insert((found.role, found.label)))
            .map(|found| {
                let label = found
                    .label
                    .map_or_else(String::new, |label| format!(" {label}"));
                format!("{}{label} ({})", found.role, found.location)
            })
            .collect()
    }
}

impl<'facts> From<&'facts Use> for UseEntry<'facts> {
    fn from(found: &'facts Use) -> Self {
        UseEntry {
            location: &found.place,
            role: found.role,
            label: found.label.as_deref(),
            enclosing: found.enclosing.as_deref(),
            expression: &found.expression,
        }
    }
}

fn uses_by_concept(facts: &[ReportFacts]) -> FxHashMap<&str, Vec<&Use>> {
    let mut seen = FxHashSet::default();
    let mut found: FxHashMap<&str, Vec<&Use>> = FxHashMap::default();
    for each in facts.iter().flat_map(|project| &project.uses) {
        if seen.insert(&each.place) {
            found.entry(&each.concept).or_default().push(each);
        }
    }
    for uses in found.values_mut() {
        uses.sort_by_key(|each| &each.place);
    }
    found
}

const fn is_arithmetic(role: Role) -> bool {
    matches!(
        role,
        Role::ElementAccess | Role::BinaryOffset | Role::Multiplicative | Role::Comparison
    )
}

const fn takes_a_name(found: &Use) -> bool {
    matches!(found.role, Role::CallArgument | Role::PropertyValue)
}

fn share_a_word(left: &[String], right: &[String]) -> bool {
    left.iter().any(|word| right.contains(word))
}

fn takes_unrelated_names(concept: &Concept, uses: &[&Use]) -> bool {
    let mut own = words_of(&concept.name);
    own.extend(words_of(concept.id.rsplit('.').next().unwrap_or_default()));
    let labels = unique(
        uses.iter()
            .filter(|found| takes_a_name(found))
            .filter_map(|found| found.label.as_deref()),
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
                let uses = uses.get(&*concept.id)?;
                let mut roles = unique(uses.iter().map(|found| found.role));
                roles.sort_unstable();
                let arithmetic = roles.iter().filter(|&&role| is_arithmetic(role)).count();
                (arithmetic > 1 || takes_unrelated_names(concept, uses)).then_some(())?;
                Some(MixedRoles {
                    member: concept.into(),
                    value: single.as_ref()?,
                    roles,
                    uses: uses.iter().map(|&found| found.into()).collect(),
                })
            },
        )
        .collect();
    found.sort_by(|left, right| by_id_and_place(&left.member, &right.member));
    found
}
