use std::collections::HashSet;
use std::ffi::OsStr;
use std::path::Path;
use std::thread;
use std::{io, iter};

use hime5_facts::{Rule, SharedConstants, paths};
use hime5_installed::package_names;
use hime5_judgement::RepositoryNames;
use hime5_project::Workspace;

use crate::git;

struct Repository {
    root: String,
    listed: Vec<String>,
    sources: Vec<String>,
    workspace: Workspace,
}

fn linked_source_of(root: &Path, path: &str) -> Option<String> {
    if !paths::is_source_path(path) {
        return None;
    }
    let linked = root.join(path);
    if !linked.symlink_metadata().ok()?.is_symlink() {
        return None;
    }
    let source = linked.canonicalize().ok()?;
    let within = source.strip_prefix(root.canonicalize().ok()?).ok()?;
    let names: Option<Vec<_>> = within.iter().map(OsStr::to_str).collect();
    Some(names?.join("/"))
}

fn read_once(root: &str, listed: Vec<String>) -> Vec<String> {
    let root = Path::new(root);
    let named: HashSet<&str> = listed.iter().map(String::as_str).collect();
    let is_read_elsewhere = |path: &String| {
        linked_source_of(root, path).is_some_and(|source| named.contains(source.as_str()))
    };
    let linked: HashSet<String> = listed
        .iter()
        .filter(|path| is_read_elsewhere(path))
        .cloned()
        .collect();
    listed
        .into_iter()
        .filter(|path| !linked.contains(path))
        .collect()
}

impl Repository {
    fn at(root: String) -> io::Result<Self> {
        let root = if cfg!(windows) {
            root.replace('\\', "/")
        } else {
            root
        };
        let listed = read_once(&root, git::files_in(&root)?);
        let generated = git::generated_among(&root, &listed)?;
        let workspace = Workspace::new(&root, &listed, &generated);
        let sources = listed
            .iter()
            .filter(|path| paths::is_source_path(path) && !generated.contains(*path))
            .cloned()
            .collect();
        Ok(Self {
            root,
            listed,
            sources,
            workspace,
        })
    }

    fn names(&self) -> RepositoryNames<'_> {
        let listed = || self.listed.iter().map(String::as_str);
        RepositoryNames::new(&self.root, listed(), package_names(&self.root, listed()))
    }
}

pub fn read(root: String, shared_constants: String, reported: Vec<String>) -> io::Result<String> {
    let reported = reported
        .into_iter()
        .map(|rule| serde_json::from_value(rule.into()))
        .collect::<Result<Vec<Rule>, _>>()?;
    let shared = SharedConstants::try_from(shared_constants)?;
    let repository = Repository::at(root)?;
    let (facts, faults) = repository.workspace.facts(&shared);
    let found = hime5_judgement::read(
        &reported,
        &facts,
        &repository.names(),
        &repository.sources,
        &faults,
    );
    let answer = serde_json::to_string(&found)?;
    thread::spawn(move || drop((facts, repository)));
    Ok(answer)
}

pub fn report(root: String, json: bool) -> io::Result<String> {
    let repository = Repository::at(root)?;
    let (judged, facts, faults) = repository.workspace.report_facts();
    if facts.is_empty() {
        let missing = format!(
            "no tsconfig.json under {} reads a TypeScript file",
            repository.root
        );
        let lines: Vec<String> = iter::once(missing).chain(faults).collect();
        return Err(io::Error::other(lines.join("\n")));
    }
    let found = hime5_judgement::report(
        paths::base_name(&repository.root),
        &repository.names(),
        &judged,
        &facts,
        &faults,
    );
    let answer = if json {
        serde_json::to_string(&found)?
    } else {
        found.to_string()
    };
    thread::spawn(move || drop((judged, facts, repository)));
    Ok(answer)
}
