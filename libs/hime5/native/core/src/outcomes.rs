use std::rc::Rc;

use rustc_hash::FxHashSet;

use crate::analysis::Analysis;
use crate::consts::spelled_values_in;
use crate::facts::{Comparison, Problem, Settled, SiteOutcome, SitePlace, Unowned};
use crate::library::{Entry, Library};
use crate::lookup::{ACROSS_PACKAGES, Holder, describe_holders, holder_of, tagged_type_holders_of};
use crate::owners::{Owner, owned_values};
use crate::sites::Site;
use crate::syntax;
use crate::value::{Value, describe_values, has_text, is_subset};

const MINIMUM_SET_SIZE: usize = 2;
pub const CANDIDATE_LIMIT: usize = 3;

type Values = Vec<Value<'static>>;

const fn settled(fallback: Settled) -> SiteOutcome {
    SiteOutcome {
        comparison: None,
        fallback,
    }
}

fn problem_only(problem: Option<Problem>) -> SiteOutcome {
    settled(Settled {
        problems: problem.into_iter().collect(),
        unowned: Vec::new(),
    })
}

fn list_candidates(candidates: &[String]) -> String {
    let shown = candidates[..candidates.len().min(CANDIDATE_LIMIT)].join(", ");
    if candidates.len() > CANDIDATE_LIMIT {
        return format!("{shown} and {} more", candidates.len() - CANDIDATE_LIMIT);
    }
    shown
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

impl Analysis<'_, '_, '_> {
    fn place_of(&mut self, site: &Site) -> SitePlace {
        let place = self.project.place_of(site.node);
        SitePlace {
            file: place.file,
            line: place.line,
            column: place.column,
            declaration: site.declaration.map(|key| self.project.text_of(key)),
            concept: site.concept.as_deref().map(Into::into),
        }
    }

    fn compared(
        &mut self,
        site: &Site,
        values: &[Value<'static>],
        owners: &[Rc<Owner>],
        fallback: Settled,
    ) -> SiteOutcome {
        if site.is_distinct || values.len() < MINIMUM_SET_SIZE {
            return settled(fallback);
        }
        let comparison = Comparison {
            site: self.place_of(site),
            values: values.iter().map(|&value| value.into()).collect(),
            excluded: owners
                .iter()
                .map(|owner| self.project.text_of(owner.key))
                .collect(),
        };
        SiteOutcome {
            comparison: Some(comparison),
            fallback,
        }
    }

    fn restated_problem(
        &mut self,
        site: &Site,
        owners: &[Rc<Owner>],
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
        let holders: Vec<Holder> = owners.iter().map(|owner| holder_of(owner)).collect();
        let message = format!(
            "The values {} are owned by {}. Derive them from the owner instead of restating them as literals. {ACROSS_PACKAGES}",
            describe_values(restated),
            describe_holders(&holders)
        );
        Some(
            self.project
                .problem_at(site.node, "owner-value-set", message),
        )
    }

    fn derived_outcome(&mut self, site: &Site) -> SiteOutcome {
        let owners = self.lookup.owners_behind_all(self.project, &site.sources);
        let holders = if owners.is_empty() {
            tagged_type_holders_of(self.project, &site.sources)
        } else {
            owners.iter().map(|owner| holder_of(owner)).collect()
        };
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
        if site
            .declaration
            .is_some_and(|key| self.lookup.known(key).is_some())
        {
            return self.compared(site, &added, &owners, Settled::default());
        }
        if !holders.is_empty() && !added.is_empty() {
            let message = format!(
                "This set adds {} to {}. Add the values to the owner, or register the wider set as its own concept. {ACROSS_PACKAGES}",
                describe_values(added),
                describe_holders(&holders)
            );
            let problem = self
                .project
                .problem_at(site.node, "owner-extension", message);
            return problem_only(Some(problem));
        }
        problem_only(self.restated_problem(site, &owners, &held))
    }

    fn library_candidates(&mut self, at: usize) -> Vec<String> {
        let flows = if let Some(flows) = self.flows.get() {
            flows
        } else {
            let flows = self.project.flows(&self.sites);
            self.flows.get_or_init(|| flows)
        };
        let flowing = unique_texts(
            flows
                .iter()
                .filter(|flow| flow.site == at)
                .map(|flow| flow.target.clone()),
        );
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

    fn library_settled(&mut self, at: usize) -> Settled {
        let candidates = self.library_candidates(at);
        let site = &self.sites[at];
        if !candidates.is_empty() {
            let message = format!(
                "The values {} restate a dependency type: {}. Derive this set from the library type.",
                describe_values(site.values.iter().copied()),
                list_candidates(&candidates)
            );
            let problem = self
                .project
                .problem_at(site.node, "library-value-set", message);
            return Settled {
                problems: vec![problem],
                unowned: Vec::new(),
            };
        }
        let place = self.project.place_of(site.node);
        let unowned = Unowned {
            file: place.file,
            start: syntax::utf16_offset(site.file, site.start),
            line: place.line,
            column: place.column,
            concept: site.concept.as_deref().map(Into::into),
            values: owned_values(&site.values),
        };
        Settled {
            problems: Vec::new(),
            unowned: vec![unowned],
        }
    }

    fn original_outcome(&mut self, at: usize) -> SiteOutcome {
        let site = &self.sites[at];
        if site.is_distinct {
            return settled(Settled::default());
        }
        let is_owner = site
            .declaration
            .is_some_and(|key| self.lookup.known(key).is_some());
        let fallback = if is_owner {
            Settled::default()
        } else {
            self.library_settled(at)
        };
        let sites = std::mem::take(&mut self.sites);
        let outcome = self.compared(&sites[at], &sites[at].values, &[], fallback);
        self.sites = sites;
        outcome
    }

    pub fn outcomes(&mut self) -> Vec<SiteOutcome> {
        let mut found = Vec::new();
        for at in 0..self.sites.len() {
            let outcome = if self.sites[at].sources.is_empty() {
                self.original_outcome(at)
            } else {
                let sites = std::mem::take(&mut self.sites);
                let outcome = self.derived_outcome(&sites[at]);
                self.sites = sites;
                outcome
            };
            if outcome.comparison.is_some()
                || !outcome.fallback.problems.is_empty()
                || !outcome.fallback.unowned.is_empty()
            {
                found.push(outcome);
            }
        }
        found
    }
}
