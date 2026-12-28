use std::io;
use std::path::Path;

use crate::git;
use crate::paths;
use crate::repository::{
    RepositoryNames, format_report, format_tagged, package_names, read, report, write_missing_tags,
};
use crate::workspace::Workspace;

struct Repository {
    root: String,
    listed: Vec<String>,
    workspace: Workspace,
}

impl Repository {
    fn at(root: String) -> Self {
        let root = if cfg!(windows) {
            root.replace('\\', "/")
        } else {
            root
        };
        let (listed, generated) = std::thread::scope(|scope| {
            let generated = scope.spawn(|| git::generated_files_in(&root));
            (git::files_in(&root), generated.join().unwrap_or_default())
        });
        let workspace = Workspace::new(&root, &listed, generated);
        Self {
            root,
            listed,
            workspace,
        }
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

fn free_later(held: impl Send + 'static) {
    tsrs_compiler::worker_pool().spawn(move || drop(held));
}

pub fn read_repository(root: String) -> io::Result<String> {
    let repository = Repository::at(root);
    let facts = repository.workspace.facts();
    let answer = serde_json::to_string(&read(&facts, &repository.names()))?;
    free_later((facts, repository));
    Ok(answer)
}

pub fn tag_repository(root: String) -> io::Result<String> {
    let repository = Repository::at(root);
    let facts = repository.workspace.facts();
    let answer = format_tagged(&write_missing_tags(Path::new(&repository.root), &facts)?);
    free_later((facts, repository));
    Ok(answer)
}

pub fn report_repository(root: String, json: bool) -> io::Result<String> {
    let repository = Repository::at(root);
    let facts = repository.workspace.report_facts();
    let found = report(paths::base_name(&repository.root), &facts);
    let answer = if json {
        serde_json::to_string(&found)?
    } else {
        format_report(&found)
    };
    free_later((facts, repository));
    Ok(answer)
}
