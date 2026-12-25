use std::cell::OnceCell;

use rustc_hash::{FxHashMap, FxHashSet};

use crate::paths;
use crate::syntax;

const DIRECTORY: Option<&str> = Some("/");
const LEAST: usize = 2;
const PREFIXES: [&str; 2] = ["!", "./"];
const GLOB: [char; 4] = ['*', '?', '{', '['];

type Kinds<'listing> = FxHashMap<&'listing str, Option<&'listing str>>;

#[derive(Debug)]
pub struct RepositoryNames<'listing> {
    root: &'listing str,
    kinds: Kinds<'listing>,
    packages: FxHashSet<String>,
    siblings: OnceCell<FxHashMap<Group<'listing>, usize>>,
}

type Group<'listing> = (&'listing str, &'listing str);

impl<'listing> RepositoryNames<'listing> {
    pub fn new(
        root: &'listing str,
        listed: impl IntoIterator<Item = &'listing str>,
        packages: impl IntoIterator<Item = String>,
    ) -> Self {
        let mut kinds = Kinds::default();
        for file in listed {
            kinds.entry(file).or_insert_with(|| paths::extension(file));
            let mut directory = paths::parent(file);
            while directory != paths::ROOT && kinds.insert(directory, DIRECTORY) != Some(DIRECTORY)
            {
                directory = paths::parent(directory);
            }
        }
        RepositoryNames {
            root,
            kinds,
            packages: packages.into_iter().collect(),
            siblings: OnceCell::new(),
        }
    }

    pub fn is_package(&self, name: &str) -> bool {
        self.packages.contains(name)
    }

    fn entry_named(&self, file: &str, name: &str) -> Option<(&'listing str, &'listing str)> {
        let bare = without_prefixes(name);
        if bare.is_empty() || bare.contains(GLOB) {
            return None;
        }
        let (path, kind) = self
            .kinds
            .get_key_value(paths::resolved(self.root, file, bare).as_str())
            .or_else(|| self.kinds.get_key_value(bare))?;
        kind.map(|kind| (*path, kind))
    }

    fn siblings(&self, group: Group<'listing>) -> usize {
        let siblings = self.siblings.get_or_init(|| {
            let mut siblings = FxHashMap::default();
            for (path, kind) in &self.kinds {
                if let Some(kind) = kind {
                    *siblings.entry((paths::parent(path), *kind)).or_default() += 1;
                }
            }
            siblings
        });
        siblings.get(&group).copied().unwrap_or_default()
    }

    pub fn directory_enumerated(&self, file: &str, names: &[&str]) -> Option<&'listing str> {
        let entries = names.iter().filter_map(|name| self.entry_named(file, name));
        let mut groups: Vec<(Group<'listing>, usize)> = Vec::new();
        for (path, kind) in syntax::unique(entries) {
            let group = (paths::parent(path), kind);
            if let Some((_, count)) = groups.iter_mut().find(|(other, _)| *other == group) {
                *count += 1;
            } else {
                groups.push((group, 1));
            }
        }
        groups
            .into_iter()
            .find(|&(group, count)| count >= LEAST && count + 1 >= self.siblings(group))
            .map(|((directory, _), _)| directory)
    }
}

fn without_prefixes(name: &str) -> &str {
    let mut bare = name;
    while let Some(rest) = PREFIXES.iter().find_map(|prefix| bare.strip_prefix(prefix)) {
        bare = rest;
    }
    bare
}

#[cfg(test)]
mod tests {
    use super::RepositoryNames;

    fn enumerated<'listing>(listed: &[&'listing str], names: &[&str]) -> Option<&'listing str> {
        let listed = listed.iter().copied();
        RepositoryNames::new("/repository", listed, []).directory_enumerated("src/list.ts", names)
    }

    #[test]
    fn finds_the_directory_whose_entries_a_list_names() {
        let listed = ["docs/a.md", "docs/b.md", "docs/c.md", "src/list.ts"];
        let names = ["docs/a.md", "./docs/b.md"];
        assert_eq!(enumerated(&listed, &names), Some("docs"));
    }

    #[test]
    fn counts_a_file_named_twice_once() {
        let listed = ["LICENSE", "docs/a.md", "docs/b.md", "docs/c.md"];
        assert_eq!(enumerated(&listed, &["LICENSE", "./LICENSE"]), None);
        assert_eq!(enumerated(&listed, &["docs/a.md", "./docs/a.md"]), None);
    }

    #[test]
    fn keeps_a_file_named_like_an_extension_apart_from_the_files_that_have_it() {
        assert_eq!(
            enumerated(&[".env", "local.env"], &[".env", "local.env"]),
            None
        );
    }
}
