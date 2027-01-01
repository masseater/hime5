use hime5_facts::paths::{self, is_test_path};
use hime5_facts::{
    FileFacts, OwnedValue, Place, ProjectFacts, Rule, Text, Value, ValueSite, describe_values,
    is_subset,
};
use rustc_hash::{FxHashMap, FxHashSet};

use super::finding::Finding;
use super::names::RepositoryNames;

const LEAST: usize = 2;
const MOST_FILES: usize = 2;
const SHOWN_FILES: usize = 3;
const SHARE: usize = 2;

struct NameList<'facts> {
    site: &'facts ValueSite,
    names: Vec<&'facts str>,
}

fn name_of(value: &OwnedValue) -> Option<&str> {
    match value {
        OwnedValue::Text(text) => Some(text),
        OwnedValue::Number(_) => None,
    }
}

fn list_of(site: &ValueSite) -> Option<NameList<'_>> {
    if site.values.len() < LEAST || is_test_path(&site.place.file) {
        return None;
    }
    let names = site.values.iter().map(name_of).collect::<Option<_>>()?;
    Some(NameList { site, names })
}

#[derive(Default)]
struct Uses {
    files: Vec<usize>,
    lists: Vec<usize>,
}

struct Lists<'facts> {
    all: Vec<NameList<'facts>>,
    uses: FxHashMap<&'facts str, Uses>,
    files: Vec<&'facts str>,
    imports: FxHashMap<&'facts str, &'facts [Text]>,
}

fn described(names: &[&str]) -> String {
    describe_values(names.iter().map(|name| Value::Text(name)))
}

impl<'facts> Lists<'facts> {
    fn new(
        lists: Vec<NameList<'facts>>,
        literals: impl Iterator<Item = &'facts FileFacts>,
    ) -> Self {
        let mut found = Lists {
            uses: FxHashMap::default(),
            files: Vec::new(),
            imports: FxHashMap::default(),
            all: lists,
        };
        for (index, list) in found.all.iter().enumerate() {
            for name in &list.names {
                found.uses.entry(name).or_default().lists.push(index);
            }
        }
        let mut ids: FxHashMap<&str, usize> = FxHashMap::default();
        for facts in literals {
            found.imports.insert(&facts.file, &facts.imports);
            if is_test_path(&facts.file) {
                continue;
            }
            let id = *ids.entry(&facts.file).or_insert_with(|| {
                found.files.push(&facts.file);
                found.files.len() - 1
            });
            for value in &facts.values {
                if let Some(Uses { files, .. }) = found.uses.get_mut(value.as_str())
                    && !files.contains(&id)
                {
                    files.push(id);
                }
            }
        }
        found
    }

    fn files_using(&self, name: &str) -> &[usize] {
        self.uses.get(name).map_or(&[], |uses| &uses.files)
    }

    fn defined_elsewhere(&self, list: &NameList<'facts>, counts: &mut [usize]) -> Option<String> {
        let least = LEAST.max(list.names.len() - 1);
        let outside = |name: &str| {
            let files = self.files_using(name).iter().copied();
            files.filter(|file| *self.files[*file] != *list.site.place.file)
        };
        for file in list.names.iter().flat_map(|name| outside(name)) {
            counts[file] += 1;
        }
        let mut names = Vec::new();
        let mut files = Vec::new();
        for name in &list.names {
            let own: Vec<usize> = outside(name).filter(|file| counts[*file] == 1).collect();
            if (1..=MOST_FILES).contains(&own.len()) {
                names.push(*name);
                files.extend(own);
            }
        }
        for file in list.names.iter().flat_map(|name| outside(name)) {
            counts[file] = 0;
        }
        if names.len() < least {
            return None;
        }
        let shown: Vec<&str> = files
            .iter()
            .take(SHOWN_FILES)
            .map(|file| self.files[*file])
            .collect();
        Some(format!(
            "{} are each written in another module ({}). Build this list from them, or write it as a type with an @hime5 id and give those values that type, so that adding one does not mean editing two places.",
            described(&names),
            shown.join(", ")
        ))
    }

    fn imports(&self, importer: &str, imported: &str) -> bool {
        self.imports
            .get(importer)
            .is_some_and(|files| files.iter().any(|file| **file == *imported))
    }

    fn are_connected(&self, left: &str, right: &str) -> bool {
        left == right || self.imports(left, right) || self.imports(right, left)
    }

    fn is_part(&self, list: &NameList<'facts>, other: &NameList<'facts>) -> bool {
        list.names.len() * SHARE >= other.names.len()
            && is_subset(&list.names, &other.names)
            && !is_subset(&other.names, &list.names)
            && !other.site.is_built_from(list.site)
            && self.are_connected(&list.site.place.file, &other.site.place.file)
    }

    fn part_of_another(&self, list: &NameList<'facts>) -> Option<String> {
        if list.site.naming.is_concept() {
            return None;
        }
        let uses = self.uses.get(list.names.first()?)?;
        let mut others = uses.lists.iter().map(|index| &self.all[*index]);
        let NameList { site, names } = others.find(|other| self.is_part(list, other))?;
        Some(format!(
            "they are a part of {} at {}. Name that list once and select from it with Extract or Exclude.",
            described(names),
            site.place.line_text()
        ))
    }
}

fn listed_in(repository: &RepositoryNames<'_>, list: &NameList<'_>) -> Option<String> {
    if let Some(directory) = repository.directory_enumerated(&list.site.place.file, &list.names) {
        let directory = if directory == paths::ROOT {
            "the repository root"
        } else {
            directory
        };
        return Some(format!(
            "they enumerate the entries of {directory}. Find them with a glob or derive them from the declaration that names them."
        ));
    }
    let is_package = |name: &&str| repository.is_package(name);
    let packages: Vec<&str> = list.names.iter().copied().filter(is_package).collect();
    (packages.len() >= LEAST).then(|| {
        format!(
            "{} are workspace packages. Derive them from the workspace manifests or from a property that each package declares.",
            described(&packages)
        )
    })
}

pub fn findings<'facts>(
    sites: &[&'facts ValueSite],
    facts: &'facts [ProjectFacts],
    repository: &RepositoryNames<'_>,
    copied: &FxHashSet<&Place>,
) -> Vec<(&'facts ValueSite, Finding<'facts>)> {
    let lists: Vec<NameList<'facts>> = sites.iter().filter_map(|site| list_of(site)).collect();
    if lists.is_empty() {
        return Vec::new();
    }
    let lists = Lists::new(lists, facts.iter().flat_map(|project| &project.literals));
    let mut counts = vec![0; lists.files.len()];
    let mut findings = Vec::new();
    for list in &lists.all {
        let reason = listed_in(repository, list)
            .or_else(|| lists.defined_elsewhere(list, &mut counts))
            .or_else(|| {
                let is_copied = copied.contains(&list.site.place);
                (!is_copied).then(|| lists.part_of_another(list)).flatten()
            });
        if let Some(reason) = reason {
            let names = described(&list.names);
            let message = format!("The names {names} are listed by hand, but {reason}");
            let finding = Finding::new(&list.site.place, Rule::HandWrittenNames, message);
            findings.push((list.site, finding));
        }
    }
    findings
}
