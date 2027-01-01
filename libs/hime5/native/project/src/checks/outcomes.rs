use hime5_facts::{
    ACROSS_PACKAGES, Declared, Fallback, MINIMUM_SET_SIZE, OwnedValue, Problem, Rule, SiteOutcome,
    Standing, Value, ValueSite, describe_concepts, describe_values, has_text, is_subset, owned,
};
use rustc_hash::FxHashSet;
use tsrs_ast::Kind;

use super::list_candidates;
use crate::concepts::{
    Flow, Holders, Lookup, Project, ProjectFile, Site, flows_in, tagged_type_holders_of,
};
use crate::library::{Entry, Libraries, Library};
use crate::syntax::{self, spelled_values_in};

type Values = Vec<Value<'static>>;

struct Judge<'run, 'checker, 'load> {
    project: &'run mut Project<'checker>,
    lookup: &'run mut Lookup,
    libraries: &'run Libraries<'load>,
    files: &'run [ProjectFile],
    sites: &'run [Site],
    flows: Option<Vec<Flow>>,
}

fn imported_entries<'library>(
    library: &'library Library,
    imported: &FxHashSet<&'static str>,
) -> impl Iterator<Item = &'library Entry> {
    library
        .entries()
        .iter()
        .filter(|entry| imported.contains(entry.specifier.as_ref()))
}

fn names_of(
    library: &Library,
    entry: &Entry,
    values: &[Value<'static>],
) -> impl Iterator<Item = String> {
    library
        .vocabularies_of(entry)
        .iter()
        .filter(|held| is_subset(values, &held.values))
        .map(|held| format!("{} from {}", held.type_name, entry.specifier))
}

fn unique_texts(texts: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut seen = FxHashSet::default();
    texts
        .into_iter()
        .filter(|text| seen.insert(text.clone()))
        .collect()
}

fn describe(holders: &Holders) -> String {
    describe_concepts(holders.iter().map(|holder| &holder.concept))
}

fn is_constant(site: &Site) -> bool {
    site.declared
        .is_some_and(|(_, declaration)| declaration.kind() == Kind::VariableDeclaration)
}

fn compared(site: &Site, values: &[Value<'static>]) -> Vec<OwnedValue> {
    if site.is_distinct || values.len() < MINIMUM_SET_SIZE {
        Vec::new()
    } else {
        owned(values)
    }
}

fn advice_on(site: &Site) -> &'static str {
    match site.node.kind() {
        Kind::ArrayLiteralExpression => {
            "Tie this list to the library type with `satisfies readonly <type>[]`, which needs no @hime5 tag."
        }
        Kind::UnionType => "Derive this set from the library type.",
        _ => "Tie this set to the library type with an annotation or `satisfies`.",
    }
}

impl Judge<'_, '_, '_> {
    fn owns(&self, site: &Site) -> bool {
        self.lookup.owns(site.declared.map(|(key, _)| key))
    }

    fn value_site_of(&mut self, site: &Site) -> ValueSite {
        ValueSite {
            place: self.project.place_of(site.node),
            start: syntax::utf16_offset(site.file, site.start),
            declared: site.declared.map(|(key, declaration)| Declared {
                key: self.project.text_of(key),
                place: self.project.place_of(declaration),
            }),
            concept: site.concept.as_deref().map(Into::into),
            standing: if site.is_distinct {
                Standing::Distinct
            } else if self.owns(site) {
                Standing::Owner
            } else {
                Standing::Free
            },
            values: owned(&site.values),
        }
    }

    fn restated_problem(
        &mut self,
        site: &Site,
        owners: &Holders,
        held: &FxHashSet<Value<'static>>,
    ) -> Option<Problem> {
        if owners.is_empty() {
            return None;
        }
        let spelled = spelled_values_in(site.node);
        let restated: Values = site
            .values
            .iter()
            .copied()
            .filter(|value| spelled.contains(value) && held.contains(value))
            .collect();
        if restated.is_empty() {
            return None;
        }
        let message = format!(
            "The values {} are owned by {}. Derive them from the owner instead of restating them as literals. {ACROSS_PACKAGES}",
            describe_values(restated),
            describe(owners)
        );
        Some(
            self.project
                .problem_at(site.node, Rule::OwnerValueSet, message),
        )
    }

    fn derived_outcome(&mut self, site: &Site) -> (Vec<OwnedValue>, Fallback) {
        let owners = self.lookup.owners_behind_all(self.project, &site.sources);
        let types = if owners.is_empty() {
            tagged_type_holders_of(self.project, &site.sources)
        } else {
            Vec::new()
        };
        let holders = if owners.is_empty() { &types } else { &owners };
        let held: FxHashSet<Value<'static>> = holders
            .iter()
            .flat_map(|holder| holder.values.iter().copied())
            .collect();
        let added: Values = site
            .values
            .iter()
            .copied()
            .filter(|value| !held.contains(value))
            .collect();
        if self.owns(site) {
            return (compared(site, &added), Fallback::Nothing);
        }
        let problem = if holders.is_empty() || added.is_empty() {
            self.restated_problem(site, &owners, &held)
        } else if is_constant(site) {
            None
        } else {
            let advice = if owners.is_empty() {
                "Add the values to that type."
            } else {
                "Add the values to the owner, or write the wider set as a constant that spreads the owner and has an @hime5 tag of its own, and derive every type from that constant."
            };
            let message = format!(
                "This set adds {} to {}. {advice} {ACROSS_PACKAGES}",
                describe_values(added),
                describe(holders)
            );
            Some(
                self.project
                    .problem_at(site.node, Rule::OwnerExtension, message),
            )
        };
        (
            Vec::new(),
            problem.map_or(Fallback::Nothing, Fallback::Problem),
        )
    }

    fn flow_targets_of(&mut self, at: usize) -> Vec<String> {
        let flows = self
            .flows
            .get_or_insert_with(|| flows_in(&mut self.project.reader, self.files, self.sites));
        unique_texts(
            flows
                .iter()
                .filter(|flow| flow.site == at)
                .map(|flow| flow.target.clone()),
        )
    }

    fn library_candidates(&mut self, at: usize) -> Vec<String> {
        let flowing = self.flow_targets_of(at);
        let site = &self.sites[at];
        if !flowing.is_empty() || !has_text(site.values.iter().copied()) {
            return flowing;
        }
        let imported = syntax::imports_of(site.file);
        let outline = self.libraries.outline();
        let is_settled = imported_entries(outline, &imported).all(|entry| {
            !outline.is_partial(entry) && names_of(outline, entry, &site.values).next().is_none()
        });
        if is_settled {
            return Vec::new();
        }
        let library = self.libraries.complete();
        unique_texts(
            imported_entries(library, &imported)
                .flat_map(|entry| names_of(library, entry, &site.values)),
        )
    }

    fn library_fallback(&mut self, at: usize) -> Fallback {
        let candidates = self.library_candidates(at);
        let site = &self.sites[at];
        if candidates.is_empty() {
            return Fallback::Unmatched;
        }
        let message = format!(
            "The values {} restate a dependency type: {}. {}",
            describe_values(site.values.iter().copied()),
            list_candidates(&candidates),
            advice_on(site)
        );
        Fallback::Problem(
            self.project
                .problem_at(site.node, Rule::LibraryValueSet, message),
        )
    }

    fn outcome_at(&mut self, at: usize) -> Option<SiteOutcome> {
        let site = &self.sites[at];
        let (compared, fallback) = if site.sources.is_empty() {
            (compared(site, &site.values), self.library_fallback(at))
        } else {
            self.derived_outcome(site)
        };
        if compared.is_empty() && matches!(fallback, Fallback::Nothing) {
            return None;
        }
        Some(SiteOutcome {
            site: self.value_site_of(site),
            compared,
            fallback,
        })
    }
}

pub fn outcomes(
    project: &mut Project<'_>,
    lookup: &mut Lookup,
    libraries: &Libraries<'_>,
    files: &[ProjectFile],
    sites: &[Site],
) -> Vec<SiteOutcome> {
    let mut judge = Judge {
        project,
        lookup,
        libraries,
        files,
        sites,
        flows: None,
    };
    (0..sites.len())
        .filter_map(|at| judge.outcome_at(at))
        .collect()
}
