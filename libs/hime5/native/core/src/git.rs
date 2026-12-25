use std::process::{Command, Stdio};

use rustc_hash::FxHashSet;

const SHOWN: [&str; 4] = [
    "--cached",
    "--others",
    "--exclude-standard",
    "--exclude=node_modules/",
];
const GENERATED: [&str; 2] = ["--", ":(attr:linguist-generated)"];

fn listed(root: &str, arguments: &[&str]) -> Vec<String> {
    let output = Command::new("git")
        .args(["-C", root, "ls-files", "-z"])
        .args(arguments)
        .stderr(Stdio::inherit())
        .output();
    output.map_or_else(
        |_| Vec::new(),
        |output| {
            String::from_utf8_lossy(&output.stdout)
                .split('\0')
                .filter(|path| !path.is_empty())
                .map(str::to_owned)
                .collect()
        },
    )
}

pub fn files_in(root: &str) -> Vec<String> {
    listed(root, &SHOWN)
}

pub fn generated_files_in(root: &str) -> FxHashSet<String> {
    listed(root, &GENERATED)
        .into_iter()
        .map(|path| format!("{root}/{path}"))
        .collect()
}
