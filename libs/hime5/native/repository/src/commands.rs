use std::collections::HashSet;
use std::path::{Path, PathBuf};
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

fn linked_source_of(path: &Path) -> Option<PathBuf> {
    if !path.symlink_metadata().ok()?.is_symlink() {
        return None;
    }
    path.canonicalize().ok()
}

fn read_once(root: &str, listed: Vec<String>) -> io::Result<Vec<String>> {
    let named = Path::new(root).canonicalize()?;
    let mut read: HashSet<PathBuf> = listed
        .iter()
        .map(|path| {
            path.split('/')
                .fold(named.clone(), |held, part| held.join(part))
        })
        .collect();
    let mut kept = listed;
    kept.retain(|path| {
        !paths::is_source_path(path)
            || linked_source_of(&Path::new(root).join(path))
                .is_none_or(|source| read.insert(source))
    });
    Ok(kept)
}

impl Repository {
    fn at(root: String) -> io::Result<Self> {
        let root = if cfg!(windows) {
            root.replace('\\', "/")
        } else {
            root
        };
        let listed = read_once(&root, git::files_in(&root)?)?;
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
