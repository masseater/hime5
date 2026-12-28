use std::io;
use std::path::Path;

use crate::inputs::Inputs;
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
    fn at(root: String, inputs: &'static dyn Inputs) -> Self {
        let root = if cfg!(windows) {
            root.replace('\\', "/")
        } else {
            root
        };
        let listing = inputs.listing(&root);
        let workspace = Workspace::new(&root, listing.configs, listing.generated, inputs);
        Self {
            root,
            listed: listing.files,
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

pub fn read_repository(root: String, inputs: &'static dyn Inputs) -> io::Result<String> {
    let repository = Repository::at(root, inputs);
    let facts = repository.workspace.facts();
    Ok(serde_json::to_string(&read(&facts, &repository.names()))?)
}

pub fn tag_repository(root: String, inputs: &'static dyn Inputs) -> io::Result<String> {
    let repository = Repository::at(root, inputs);
    let facts = repository.workspace.facts();
    Ok(format_tagged(&write_missing_tags(
        Path::new(&repository.root),
        &facts,
    )?))
}

pub fn report_repository(
    root: String,
    json: bool,
    inputs: &'static dyn Inputs,
) -> io::Result<String> {
    let repository = Repository::at(root, inputs);
    let facts = repository.workspace.report_facts();
    let found = report(paths::base_name(&repository.root), &facts);
    if json {
        return Ok(serde_json::to_string(&found)?);
    }
    Ok(format_report(&found))
}
