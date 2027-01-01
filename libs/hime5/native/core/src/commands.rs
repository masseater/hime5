use std::io;
use std::path::Path;

use hime5_facts::paths;
use hime5_installed::package_names;
use hime5_judgement::{RepositoryNames, read, report};
use hime5_project::{Workspace, free_later};

use crate::git;
use crate::tag_writer::{format_tagged, write_missing_tags};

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

pub fn read_repository(root: String) -> io::Result<String> {
    let repository = Repository::at(root)?;
    let facts = repository.workspace.facts();
    let answer = serde_json::to_string(&read(&facts, &repository.names(), &repository.sources))?;
    free_later((facts, repository));
    Ok(answer)
}

pub fn tag_repository(root: String) -> io::Result<String> {
    let repository = Repository::at(root)?;
    let facts = repository.workspace.facts();
    let answer = format_tagged(&write_missing_tags(Path::new(&repository.root), &facts)?);
    free_later((facts, repository));
    Ok(answer)
}

pub fn report_repository(root: String, json: bool) -> io::Result<String> {
    let repository = Repository::at(root)?;
    let facts = repository.workspace.report_facts();
    let found = report(paths::base_name(&repository.root), &facts);
    let answer = if json {
        serde_json::to_string(&found)?
    } else {
        found.to_string()
    };
    free_later((facts, repository));
    Ok(answer)
}
