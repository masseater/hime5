use hime5_facts::{
    ACROSS_PACKAGES, Declared, Fallback, MINIMUM_SET_SIZE, Naming, OwnedValue, Problem, Rule,
    SiteOutcome, Text, Value, ValueSite, WIDER_SET, describe_concepts, describe_values, has_text,
    is_subset, owned, unique,
};
use hime5_installed::ModuleFormat;
use rustc_hash::FxHashSet;
use tsrs_ast::Kind;

use super::copies::list_candidates;
use super::flows::{Flow, flows_in};
use super::sites::Site;
use crate::concepts::{Holders, Lookup, Project, ProjectFile, tagged_type_holders_of};
use crate::library::{Entry, Libraries, Library, NamedValues};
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
    format: ModuleFormat,
) -> impl Iterator<Item = &'library Entry> {
    library
        .entries()
        .iter()
        .filter(move |entry| entry.serves(format) && imported.contains(entry.specifier.as_ref()))
}

fn named_by<'library>(
    library: &'library Library,
    entry: &'library Entry,
    values: &[Value<'static>],
) -> impl Iterator<Item = &'library NamedValues> {
    library
        .named_values_of(entry)
        .iter()
        .filter(|held| is_subset(values, &held.values))
}

fn describe(holders: &Holders) -> String {
    describe_concepts(holders.iter().map(|holder| &holder.concept))
}

fn is_constant(site: &Site) -> bool {
    !syntax::is_set_type(site.node)
        && site
            .declared
            .is_some_and(|(_, declaration)| declaration.kind() == Kind::VariableDeclaration)
}

fn compared(values: &[Value<'static>]) -> Vec<OwnedValue> {
    if values.len() < MINIMUM_SET_SIZE {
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
        Kind::UnionType | Kind::TupleType => "Derive this set from the library type.",
        _ => "Tie this set to the library type with an annotation or `satisfies`.",
    }
}

impl Judge<'_, '_, '_> {
    fn owns(&self, site: &Site) -> bool {
        self.lookup.owns(site.declared.map(|(key, _)| key))
    }

    fn value_site_of(&mut self, site: &Site) -> ValueSite {
        let mut sources = self.project.reader.source_keys_of(site.node);
        if let Some((own, declaration)) = site.declared {
            sources.extend(self.project.reader.derivation_sources_of(declaration));
            sources.retain(|&key| key != own);
        }
        let built_from = unique(sources)
            .into_iter()
            .map(|key| self.project.text_of(key))
            .collect();
        ValueSite {
            place: self.project.place_of(site.node),
            start: syntax::utf16_offset(site.file, site.start),
            declared: site.declared.map(|(key, declaration)| Declared {
                key: self.project.text_of(key),
                place: self.project.place_of(declaration),
            }),
            naming: match &site.naming {
                Naming::Tagged(id) if self.owns(site) => Naming::Concept(Text::clone(id)),
                naming => naming.clone(),
            },
            values: owned(&site.values),
            built_from,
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
        let paths = self.project.reader.paths_from(&site.sources);
        let owners = self.lookup.owners_along(self.project, &paths);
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
        let spelled = spelled_values_in(site.node);
        let added: Values = site
            .values
            .iter()
            .copied()
            .filter(|value| spelled.contains(value) && !held.contains(value))
            .collect();
        let compared = if self.owns(site) {
            compared(&added)
        } else {
            Vec::new()
        };
        let problem = if holders.is_empty() || added.is_empty() {
            self.restated_problem(site, &owners, &held)
        } else if is_constant(site) {
            None
        } else {
            let advice = if owners.is_empty() {
                "Add the values to that type."
            } else {
                WIDER_SET
            };
            let message = format!(
                "This set adds {} to {}. {advice} {ACROSS_PACKAGES}",
                describe_values(added.iter().copied()),
                describe(holders)
            );
            Some(
                self.project
                    .problem_at(site.node, Rule::OwnerExtension, message),
            )
        };
        (
            compared,
            problem.map_or(Fallback::Nothing, Fallback::Source),
        )
    }

    fn flow_targets_of(&mut self, at: usize) -> Vec<String> {
        let flows = self
            .flows
            .get_or_insert_with(|| flows_in(&mut self.project.reader, self.files, self.sites));
        unique(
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
        let format = self.project.reader.module_format_of(site.file);
        let outline = self.libraries.outline();
        let may_restate = imported_entries(outline, &imported, format).any(|entry| {
            outline.is_partial(entry) || named_by(outline, entry, &site.values).next().is_some()
        });
        if !may_restate {
            return Vec::new();
        }
        let library = self.libraries.complete();
        let derived = self.project.reader.derived_declarations_of(site.node);
        let mut found = Vec::new();
        for entry in imported_entries(library, &imported, format) {
            for held in named_by(library, entry, &site.values) {
                if held.is_among(&derived) {
                    return Vec::new();
                }
                found.push(format!("{} from {}", held.type_name, entry.specifier));
            }
        }
        unique(found)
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
        Fallback::Dependency(
            self.project
                .problem_at(site.node, Rule::LibraryValueSet, message),
        )
    }

    fn outcome_at(&mut self, at: usize) -> Option<SiteOutcome> {
        let site = &self.sites[at];
        let (compared, fallback) = if site.sources.is_empty() {
            (compared(&site.values), self.library_fallback(at))
        } else {
            self.derived_outcome(site)
        };
        if site.declared.is_none() && compared.is_empty() && matches!(fallback, Fallback::Nothing) {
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
