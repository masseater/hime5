use rustc_hash::{FxHashMap, FxHashSet};
use serde::Serialize;

use super::clusters::{
    self, EqualValues, Location, Member, SimilarShapes, definitions, equal_values, similar_shapes,
};
use super::finding::compare_places;
use super::overlaps::describe;
use super::scan::{Holding, Scan, relation_of};
use crate::facts::{Candidate, Known, LooseLiteral, Owner, ReportFacts};
use crate::strings;
use crate::syntax::is_test_path;
use crate::value::{OwnedValue, Value};

#[derive(Debug, Serialize)]
pub struct OwnedLiteral<'facts> {
    pub file: &'facts str,
    pub line: usize,
    pub column: usize,
    pub location: Location<'facts>,
    pub value: &'facts OwnedValue,
    #[serde(rename = "expectedType")]
    pub expected_type: &'facts str,
    pub owners: Vec<Member<'facts>>,
}

#[derive(Debug, Serialize)]
pub struct Overlap<'facts> {
    pub relation: Known,
    #[serde(flatten)]
    pub member: Member<'facts>,
}

#[derive(Debug, Serialize)]
pub struct DistinctValues<'facts> {
    #[serde(rename = "conceptId")]
    pub id: &'facts str,
    pub name: &'facts str,
    pub kind: Known,
    pub package: Option<&'facts str>,
    pub file: &'facts str,
    pub line: usize,
    pub column: usize,
    pub location: Location<'facts>,
    pub values: &'facts [OwnedValue],
    pub reason: &'facts str,
    pub overlaps: Vec<Overlap<'facts>>,
}

#[derive(Debug, Serialize)]
pub struct Report<'facts> {
    pub repository: &'facts str,
    #[serde(rename = "similarShapes")]
    pub similar_shapes: Vec<SimilarShapes<'facts>>,
    #[serde(rename = "equalValues")]
    pub equal_values: Vec<EqualValues<'facts>>,
    #[serde(rename = "nonOwnerLiterals")]
    pub owned_literals: Vec<OwnedLiteral<'facts>>,
    #[serde(rename = "distinctValueSets")]
    pub distinct_values: Vec<DistinctValues<'facts>>,
}

fn owners_by_value<'facts>(scan: &Scan<'facts>) -> FxHashMap<Value<'facts>, Vec<&'facts Owner>> {
    let mut owners = scan.owners.clone();
    owners.sort_by(|left, right| strings::compare(&left.concept.id, &right.concept.id));
    let mut found: FxHashMap<Value<'_>, Vec<&Owner>> = FxHashMap::default();
    for owner in owners {
        for value in &owner.values {
            found.entry(value.borrowed()).or_default().push(owner);
        }
    }
    found
}

fn can_import(project: &ReportFacts, package: Option<&str>) -> bool {
    project.owner_scan.package.as_deref() == package
        || package.is_some_and(|name| project.dependencies.iter().any(|held| held == name))
}

fn owned_literals<'facts>(
    scan: &Scan<'facts>,
    projects: &'facts [ReportFacts],
) -> Vec<OwnedLiteral<'facts>> {
    let owners = owners_by_value(scan);
    let mut seen = FxHashSet::default();
    let mut found: Vec<_> = projects
        .iter()
        .flat_map(|project| {
            project
                .literals
                .iter()
                .map(move |literal| (project, literal))
        })
        .filter_map(|(project, literal)| {
            let LooseLiteral {
                file,
                line,
                column,
                value,
                expected_type,
                accepted,
            } = literal;
            let owners: Vec<Member<'_>> = owners
                .get(&value.borrowed())?
                .iter()
                .filter(|owner| {
                    accepted.holds_all(&owner.values)
                        && can_import(project, owner.concept.package.as_deref())
                })
                .map(|owner| (&owner.concept).into())
                .collect();
            if owners.is_empty() {
                return None;
            }
            seen.insert((file, line, column, value.borrowed()))
                .then(|| OwnedLiteral {
                    file,
                    line: *line,
                    column: *column,
                    location: Location::new(file, *line, *column),
                    value,
                    expected_type,
                    owners,
                })
        })
        .collect();
    found.sort_by(|left, right| {
        compare_places(
            (left.file, left.line, left.column),
            (right.file, right.line, right.column),
        )
    });
    found
}

fn distinct_values<'facts>(
    candidate: &'facts Candidate,
    holdings: &[Holding<'facts>],
) -> Option<DistinctValues<'facts>> {
    let mut overlaps: Vec<_> = holdings
        .iter()
        .filter_map(|holding| {
            relation_of(candidate, holding).map(|relation| Overlap {
                relation,
                member: holding.concept.into(),
            })
        })
        .collect();
    overlaps.sort_by(|left, right| strings::compare(left.member.id, right.member.id));
    let concept = &candidate.concept;
    let Member {
        id,
        name,
        package,
        location,
    } = concept.into();
    (!overlaps.is_empty()).then(|| DistinctValues {
        id,
        name,
        kind: candidate.kind,
        package,
        file: &concept.file,
        line: concept.line,
        column: concept.column,
        location,
        values: &candidate.values,
        reason: &candidate.reason,
        overlaps,
    })
}

fn all_distinct_values<'facts>(scan: &Scan<'facts>) -> Vec<DistinctValues<'facts>> {
    let mut candidates: Vec<&Candidate> = scan
        .candidates
        .iter()
        .copied()
        .filter(|candidate| !is_test_path(&candidate.concept.file))
        .collect();
    candidates.sort_by(|left, right| {
        clusters::compare(&(&left.concept).into(), &(&right.concept).into())
    });
    let holdings = scan.holdings();
    candidates
        .into_iter()
        .filter_map(|candidate| distinct_values(candidate, &holdings))
        .collect()
}

#[must_use]
pub fn report<'facts>(repository: &'facts str, facts: &'facts [ReportFacts]) -> Report<'facts> {
    let scan = Scan::new(facts.iter().map(|project| &project.owner_scan));
    let definitions = definitions(facts.iter().flat_map(|project| &project.concepts));
    Report {
        repository,
        similar_shapes: similar_shapes(&definitions),
        equal_values: equal_values(&definitions),
        owned_literals: owned_literals(&scan, facts),
        distinct_values: all_distinct_values(&scan),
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

#[must_use]
pub fn format_report(report: &Report<'_>) -> String {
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
            describe(cluster.values),
            members_text(&cluster.concepts)
        )
    });
    let literals = report.owned_literals.iter().map(|literal| {
        format!(
            "{} {} (expected {}) -> {}",
            literal.location,
            describe(std::slice::from_ref(literal.value)),
            literal.expected_type,
            members_text(&literal.owners)
        )
    });
    let distinct = report.distinct_values.iter().map(|set| {
        let overlaps = joined(&set.overlaps, |Overlap { relation, member }| {
            format!("{relation}:{} ({})", member.id, member.location)
        });
        format!(
            "{} ({}) [{}] overlaps [{overlaps}] — {}",
            set.id,
            set.location,
            describe(set.values),
            set.reason
        )
    });
    [
        section("Similar shapes", similar),
        section("Equal value sets", equal),
        section("Owner literals in non-owner positions", literals),
        section("Distinct value sets", distinct),
    ]
    .join("\n\n")
}
