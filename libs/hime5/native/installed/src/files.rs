use std::fs::{self, File};
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};

use hime5_facts::paths;
use tsrs_vfs::osvfs;

const MOST_LINKS: usize = 40;

pub struct Entry {
    pub path: PathBuf,
    pub is_directory: bool,
}

pub enum Link {
    Missing,
    None,
    To(String),
    Unreadable,
}

struct Unreadable;

pub trait Files: Sync {
    fn read_into(&self, path: &Path, text: &mut Vec<u8>) -> bool;
    fn is_file(&self, path: &str) -> bool;
    fn is_directory(&self, path: &str) -> bool;
    fn entries(&self, directory: &Path) -> Vec<Entry>;
    fn link(&self, path: &str) -> Link;
    fn real(&self, path: &str) -> Option<String>;

    fn read(&self, path: &str) -> Option<Vec<u8>> {
        let mut text = Vec::new();
        self.read_into(Path::new(path), &mut text).then_some(text)
    }

    fn real_below(&self, base: &str, path: &str) -> Option<String> {
        let whole = || format!("{base}/{path}");
        if cfg!(windows) {
            return self.real(&whole());
        }
        follow(self, base, path, &mut 0).unwrap_or_else(|Unreadable| self.real(&whole()))
    }
}

fn follow<F: Files + ?Sized>(
    files: &F,
    base: &str,
    path: &str,
    links: &mut usize,
) -> Result<Option<String>, Unreadable> {
    let mut at = base.to_owned();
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
            Link::Missing => return Ok(None),
            Link::Unreadable => return Err(Unreadable),
            Link::To(target) => {
                *links += 1;
                if *links > MOST_LINKS {
                    return Ok(None);
                }
                let from = if target.starts_with('/') {
                    ""
                } else {
                    &at[..known]
                };
                let Some(found) = follow(files, from, &target, links)? else {
                    return Ok(None);
                };
                at = found;
            }
        }
    }
    Ok(Some(at))
}

pub struct Disk;

impl Files for Disk {
    fn read_into(&self, path: &Path, text: &mut Vec<u8>) -> bool {
        text.clear();
        File::open(path)
            .and_then(|file| file.take(u64::MAX).read_to_end(text))
            .is_ok()
    }

    fn is_file(&self, path: &str) -> bool {
        Path::new(path).is_file()
    }

    fn is_directory(&self, path: &str) -> bool {
        Path::new(path).is_dir()
    }

    fn entries(&self, directory: &Path) -> Vec<Entry> {
        let found = fs::read_dir(directory).into_iter().flatten().flatten();
        found
            .filter_map(|entry| {
                let kind = entry.file_type().ok()?;
                let path = entry.path();
                Some(Entry {
                    is_directory: kind.is_dir() || kind.is_symlink() && path.is_dir(),
                    path,
                })
            })
            .collect()
    }

    fn link(&self, path: &str) -> Link {
        match fs::read_link(path) {
            Ok(target) => target
                .into_os_string()
                .into_string()
                .map_or(Link::Unreadable, Link::To),
            Err(error) if error.kind() == ErrorKind::InvalidInput => Link::None,
            Err(_) => Link::Missing,
        }
    }

    fn real(&self, path: &str) -> Option<String> {
        Path::new(path).exists().then(|| osvfs::fs().realpath(path))
    }
}

#[cfg(test)]
pub mod memory {
    use std::collections::BTreeMap;
    use std::path::Path;

    use super::{Entry, Files, Link, follow};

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

        fn text_of(&self, path: &Path) -> Option<&'static str> {
            match self.nodes.get(self.real(path.to_str()?)?.as_str())? {
                Node::Text(text) => Some(text),
                Node::Link(_) => None,
            }
        }

        fn holds(&self, directory: &str) -> bool {
            self.nodes.keys().any(|path| {
                path.strip_prefix(directory)
                    .is_some_and(|rest| rest.starts_with('/'))
            })
        }
    }

    impl Files for Memory {
        fn read_into(&self, path: &Path, text: &mut Vec<u8>) -> bool {
            text.clear();
            self.text_of(path)
                .map(|found| text.extend_from_slice(found.as_bytes()))
                .is_some()
        }

        fn is_file(&self, path: &str) -> bool {
            self.text_of(Path::new(path)).is_some()
        }

        fn is_directory(&self, path: &str) -> bool {
            self.real(path).is_some_and(|real| self.holds(&real))
        }

        fn entries(&self, directory: &Path) -> Vec<Entry> {
            let Some(real) = directory.to_str().and_then(|path| self.real(path)) else {
                return Vec::new();
            };
            let mut names: Vec<&str> = self
                .nodes
                .keys()
                .filter_map(|path| path.strip_prefix(real.as_str())?.strip_prefix('/'))
                .filter_map(|rest| rest.split('/').next())
                .collect();
            names.dedup();
            names
                .into_iter()
                .map(|name| Entry {
                    path: directory.join(name),
                    is_directory: self.is_directory(&format!("{real}/{name}")),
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

        fn real(&self, path: &str) -> Option<String> {
            follow(self, "", path, &mut 0).unwrap_or_default()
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
        assert_eq!(real("/node_modules/a/index.d.ts").as_deref(), Some(found));
        assert_eq!(real("../r").as_deref(), Some("/r"));
        assert_eq!(real("node_modules/a/none.d.ts"), None);
        assert_eq!(real("node_modules/c"), None);
    }
}
