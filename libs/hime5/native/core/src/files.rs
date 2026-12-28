use std::fs::{self, File};
use std::io::{ErrorKind, Read};
use std::path::Path;

use tsrs_vfs::osvfs;

use crate::paths;

const MOST_LINKS: usize = 40;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    File,
    Directory,
}

pub struct Entry {
    pub name: String,
    pub kind: Kind,
}

pub enum Link {
    Missing,
    None,
    To(String),
}

pub trait Files: Sync {
    fn read_into(&self, path: &str, text: &mut Vec<u8>) -> bool;
    fn kind(&self, path: &str) -> Option<Kind>;
    fn entries(&self, directory: &str) -> Vec<Entry>;
    fn link(&self, path: &str) -> Link;

    fn read(&self, path: &str) -> Option<Vec<u8>> {
        let mut text = Vec::new();
        self.read_into(path, &mut text).then_some(text)
    }

    fn real_below(&self, base: &str, path: &str) -> Option<String> {
        follow(self, base, path, &mut 0)
    }
}

fn follow<F: Files + ?Sized>(
    files: &F,
    base: &str,
    path: &str,
    links: &mut usize,
) -> Option<String> {
    let mut at = if path.starts_with('/') { "" } else { base }.to_owned();
    for segment in path.split('/') {
        match segment {
            "" | "." => continue,
            ".." => {
                at.truncate(paths::parent(&at).trim_end_matches('/').len());
                continue;
            }
            _ => {}
        }
        let known = at.len();
        at.push('/');
        at.push_str(segment);
        match files.link(&at) {
            Link::None => {}
            Link::Missing => return None,
            Link::To(target) => {
                *links += 1;
                if *links > MOST_LINKS {
                    return None;
                }
                at = follow(files, &at[..known], &target, links)?;
            }
        }
    }
    Some(at)
}

pub struct Disk;

impl Files for Disk {
    fn read_into(&self, path: &str, text: &mut Vec<u8>) -> bool {
        text.clear();
        File::open(path)
            .and_then(|file| file.take(u64::MAX).read_to_end(text))
            .is_ok()
    }

    fn kind(&self, path: &str) -> Option<Kind> {
        fs::metadata(path).ok().map(|found| {
            if found.is_dir() {
                Kind::Directory
            } else {
                Kind::File
            }
        })
    }

    fn entries(&self, directory: &str) -> Vec<Entry> {
        let found = fs::read_dir(directory).into_iter().flatten().flatten();
        found
            .filter_map(|entry| {
                let found = entry.file_type().ok()?;
                let kind = if found.is_dir() {
                    Kind::Directory
                } else if found.is_symlink() {
                    self.kind(entry.path().to_str()?)?
                } else {
                    Kind::File
                };
                Some(Entry {
                    name: entry.file_name().into_string().ok()?,
                    kind,
                })
            })
            .collect()
    }

    fn link(&self, path: &str) -> Link {
        match fs::read_link(path) {
            Ok(target) => target
                .into_os_string()
                .into_string()
                .map_or(Link::Missing, Link::To),
            Err(error) if error.kind() == ErrorKind::InvalidInput => Link::None,
            Err(_) => Link::Missing,
        }
    }

    fn real_below(&self, base: &str, path: &str) -> Option<String> {
        if cfg!(windows) {
            let whole = if base.is_empty() {
                path.to_owned()
            } else {
                format!("{base}/{path}")
            };
            return Path::new(&whole)
                .exists()
                .then(|| osvfs::fs().realpath(&whole));
        }
        follow(self, base, path, &mut 0)
    }
}

#[cfg(test)]
pub mod memory {
    use std::collections::BTreeMap;

    use super::{Entry, Files, Kind, Link};

    enum Node {
        Text(&'static str),
        Link(&'static str),
    }

    #[derive(Default)]
    pub struct Memory {
        nodes: BTreeMap<&'static str, Node>,
    }

    impl Memory {
        pub fn with(mut self, path: &'static str, text: &'static str) -> Self {
            self.nodes.insert(path, Node::Text(text));
            self
        }

        pub fn with_link(mut self, path: &'static str, target: &'static str) -> Self {
            self.nodes.insert(path, Node::Link(target));
            self
        }

        fn holds(&self, directory: &str) -> bool {
            self.nodes.keys().any(|path| {
                path.strip_prefix(directory)
                    .is_some_and(|rest| rest.starts_with('/'))
            })
        }
    }

    impl Files for Memory {
        fn read_into(&self, path: &str, text: &mut Vec<u8>) -> bool {
            text.clear();
            let Some(Node::Text(found)) = self.nodes.get(path) else {
                return false;
            };
            text.extend_from_slice(found.as_bytes());
            true
        }

        fn kind(&self, path: &str) -> Option<Kind> {
            if self.holds(path) {
                return Some(Kind::Directory);
            }
            self.nodes.contains_key(path).then_some(Kind::File)
        }

        fn entries(&self, directory: &str) -> Vec<Entry> {
            let mut names: Vec<&str> = self
                .nodes
                .keys()
                .filter_map(|path| path.strip_prefix(directory)?.strip_prefix('/'))
                .filter_map(|rest| rest.split('/').next())
                .collect();
            names.dedup();
            names
                .into_iter()
                .filter_map(|name| {
                    Some(Entry {
                        name: name.to_owned(),
                        kind: self.kind(&format!("{directory}/{name}"))?,
                    })
                })
                .collect()
        }

        fn link(&self, path: &str) -> Link {
            match self.nodes.get(path) {
                Some(Node::Link(target)) => Link::To((*target).to_owned()),
                None if !self.holds(path) => Link::Missing,
                _ => Link::None,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Files;
    use super::memory::Memory;

    #[test]
    fn follows_the_links_below_a_directory() {
        let files = Memory::default()
            .with("/r/.pnpm/a@1/node_modules/a/index.d.ts", "")
            .with_link("/r/node_modules/a", "../.pnpm/a@1/node_modules/a")
            .with_link("/r/node_modules/b", "/r/node_modules/a")
            .with_link("/r/node_modules/c", "c");
        let real = |path| files.real_below("/r", path);
        let found = "/r/.pnpm/a@1/node_modules/a/index.d.ts";
        assert_eq!(real("node_modules/a/index.d.ts").as_deref(), Some(found));
        assert_eq!(real("node_modules/b/./index.d.ts").as_deref(), Some(found));
        assert_eq!(real("../r").as_deref(), Some("/r"));
        assert_eq!(real("node_modules/a/none.d.ts"), None);
        assert_eq!(real("node_modules/c"), None);
    }
}
