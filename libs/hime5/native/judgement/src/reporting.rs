use std::fmt;

use hime5_facts::{
    LooseLiteral, OwnedValue, Owner, Place, ProjectFacts, ReportFacts, Value, describe_values,
    distinct_concepts,
};
use rustc_hash::{FxHashMap, FxHashSet};
use serde::Serialize;

use super::clusters::{EqualValues, SimilarShapes, definitions, equal_values, similar_shapes};
use super::finding::{Finding, Restated};
use super::judge::judge;
use super::member::{Member, as_text};
use super::names::RepositoryNames;
use super::roles::{MixedRoles, mixed_roles};
use super::scan::Scan;

#[derive(Debug, Serialize)]
pub struct OwnedLiteral<'facts> {
    #[serde(serialize_with = "as_text")]
    pub location: &'facts Place,
    pub value: &'facts OwnedValue,
    #[serde(rename = "expectedType")]
    pub expected_type: &'facts str,
    pub owners: Vec<Member<'facts>>,
}

#[derive(Debug, Serialize)]
pub struct Report<'facts> {
    repository: &'facts str,
    #[serde(rename = "similarShapes")]
    similar_shapes: Vec<SimilarShapes<'facts>>,
    #[serde(rename = "equalValues")]
    equal_values: Vec<EqualValues<'facts>>,
    #[serde(rename = "nonOwnerLiterals")]
    owned_literals: Vec<OwnedLiteral<'facts>>,
    #[serde(rename = "restatedValues")]
    restated_values: Vec<Restated<'facts>>,
    #[serde(rename = "mixedRoleConcepts")]
    mixed_roles: Vec<MixedRoles<'facts>>,
    faults: &'facts [String],
}

fn owners_by_value<'facts>(scan: &Scan<'facts>) -> FxHashMap<Value<'facts>, Vec<&'facts Owner>> {
    let mut owners = scan.owners.clone();
    owners.sort_by(|left, right| left.concept.id.cmp(&right.concept.id));
    let mut found: FxHashMap<Value<'_>, Vec<&Owner>> = FxHashMap::default();
    for owner in owners {
        for value in &owner.values {
            found.entry(value.borrowed()).or_default().push(owner);
        }
    }
    found
}

fn owned_literals<'facts>(
    scan: &Scan<'facts>,
    projects: &'facts [ReportFacts],
) -> Vec<OwnedLiteral<'facts>> {
    let owners = owners_by_value(scan);
    let mut seen = FxHashSet::default();
    let mut found: Vec<_> = projects
        .iter()
        .flat_map(|project| &project.literals)
        .filter_map(|literal| {
            let LooseLiteral {
                place,
                declared,
                value,
                expected_type,
                accepted,
                scope,
            } = literal;
            let owners = owners
                .get(&value.borrowed())?
                .iter()
                .filter(|owner| {
                    !owner.is_hidden
                        && accepted.holds_all(&owner.values)
                        && scope.can_import(owner.concept.package.as_deref())
                        && !declared
                            .as_ref()
                            .is_some_and(|key| owner.derived_from.contains(key))
                })
                .map(|owner| &owner.concept);
            let owners: Vec<Member<'_>> = distinct_concepts(owners).map(Into::into).collect();
            if owners.is_empty() {
                return None;
            }
            seen.insert((place, value.borrowed()))
                .then(|| OwnedLiteral {
                    location: place,
                    value,
                    expected_type,
                    owners,
                })
        })
        .collect();
    found.sort_by_key(|literal| literal.location);
    found
}

#[must_use]
pub fn report<'facts>(
    repository: &'facts str,
    names: &RepositoryNames<'_>,
    judged: &'facts [ProjectFacts],
    facts: &'facts [ReportFacts],
    faults: &'facts [String],
) -> Report<'facts> {
    let scan = Scan::new(judged.iter().map(|project| &project.owner_scan));
    let definitions = definitions(facts.iter().flat_map(|project| &project.concepts));
    Report {
        repository,
        similar_shapes: similar_shapes(&definitions),
        equal_values: equal_values(&definitions),
        owned_literals: owned_literals(&scan, facts),
        restated_values: judge(&[], judged, &scan, names).restated,
        mixed_roles: mixed_roles(facts),
        faults,
    }
}

fn joined<Item>(
    items: impl IntoIterator<Item = Item>,
    text_of: impl FnMut(Item) -> String,
) -> String {
    items
        .into_iter()
        .map(text_of)
        .collect::<Vec<_>>()
        .join(", ")
}

fn members_text(members: &[Member<'_>]) -> String {
    joined(members, |Member { id, location, .. }| {
        format!("{id} ({location})")
    })
}

fn section(title: &str, lines: impl ExactSizeIterator<Item = String>) -> String {
    let header = format!("{title} ({}):", lines.len());
    let lines = lines.map(|line| format!("- {line}"));
    let all: Vec<_> = std::iter::once(header).chain(lines).collect();
    all.join("\n")
}

fn text_of(report: &Report<'_>) -> String {
    let similar = report.similar_shapes.iter().map(|cluster| {
        format!(
            "{}: {}",
            members_text(&cluster.concepts),
            cluster.shared.join("; ")
        )
    });
    let equal = report.equal_values.iter().map(|cluster| {
        format!(
            "[{}]: {}",
            describe_values(cluster.values),
            members_text(&cluster.concepts)
        )
    });
    let literals = report.owned_literals.iter().map(|literal| {
        format!(
            "{} {} (expected {}) -> {}",
            literal.location,
            describe_values([literal.value]),
            literal.expected_type,
            members_text(&literal.owners)
        )
    });
    let restated = report.restated_values.iter().map(|restated| {
        let Finding { place, message, .. } = &restated.finding;
        format!("{} ({place}): {message}", restated.concept)
    });
    let roles = report.mixed_roles.iter().map(|mixed| {
        let Member { id, location, .. } = mixed.member;
        format!(
            "{id} ({location}) {}: {}",
            describe_values([mixed.value]),
            mixed.described_roles().join(", ")
        )
    });
    let mut sections = vec![
        section("Similar shapes", similar),
        section("Equal value sets", equal),
        section("Owner literals in non-owner positions", literals),
        section("Values that another declaration holds", restated),
        section("Concepts used in more than one role", roles),
    ];
    if !report.faults.is_empty() {
        let faults = report.faults.iter().cloned();
        sections.push(section("Files that cannot be read", faults));
    }
    sections.join("\n\n")
}

impl fmt::Display for Report<'_> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&text_of(self))
    }
}
