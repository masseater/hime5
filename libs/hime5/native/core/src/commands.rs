use std::io;
use std::path::Path;

use hime5_facts::{SharedConstants, paths};
use hime5_installed::package_names;
use hime5_judgement::{RepositoryNames, read, report};
use hime5_project::{Workspace, free_later};

use crate::git;

struct Repository {
    root: String,
    listed: Vec<String>,
    sources: Vec<String>,
    workspace: Workspace,
}

impl Repository {
    fn at(root: String) -> io::Result<Self> {
        let root = if cfg!(windows) {
            root.replace('\\', "/")
        } else {
            root
        };
        let listed = git::files_in(&root)?;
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
        RepositoryNames::new(
            &self.root,
            listed(),
            package_names(Path::new(&self.root), listed()),
        )
    }
}

pub fn read_repository(root: String, shared_constants: String) -> io::Result<String> {
    let shared = SharedConstants::try_from(shared_constants)?;
    let repository = Repository::at(root)?;
    let (facts, faults) = repository.workspace.facts(&shared);
    let found = read(&facts, &repository.names(), &repository.sources, &faults);
    let answer = serde_json::to_string(&found)?;
    free_later((facts, repository));
    Ok(answer)
}

pub fn report_repository(root: String, json: bool) -> io::Result<String> {
    let repository = Repository::at(root)?;
    let (judged, facts, faults) = repository.workspace.report_facts();
    if facts.is_empty() {
        return Err(io::Error::other(format!(
            "no tsconfig.json under {} reads a TypeScript file",
            repository.root
        )));
    }
    let found = report(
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
    free_later((judged, facts, repository));
    Ok(answer)
}
