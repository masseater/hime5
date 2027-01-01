use std::io::{self, Write};
use std::process::{Command, Stdio};

use rustc_hash::FxHashSet;

const LISTING: [&str; 6] = [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--exclude=node_modules/",
];
const ATTRIBUTES: [&str; 4] = ["check-attr", "--stdin", "-z", "linguist-generated"];
const UNMARKED: [&str; 3] = ["unspecified", "unset", "false"];

fn answer_of(root: &str, arguments: &[&str], given: &[u8]) -> io::Result<String> {
    let mut git = Command::new("git")
        .args(["-C", root])
        .args(arguments)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let input = git.stdin.take();
    let output = std::thread::scope(|scope| {
        scope.spawn(|| input.map(|mut input| input.write_all(given)));
        git.wait_with_output()
    })?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
    }
    Err(io::Error::other(format!(
        "git {} failed with {}: {}",
        arguments.join(" "),
        output.status,
        String::from_utf8_lossy(&output.stderr).trim()
    )))
}

pub fn files_in(root: &str) -> io::Result<Vec<String>> {
    Ok(answer_of(root, &LISTING, &[])?
        .split('\0')
        .filter(|path| !path.is_empty())
        .map(str::to_owned)
        .collect())
}

pub fn generated_among(root: &str, files: &[String]) -> io::Result<FxHashSet<String>> {
    let answer = answer_of(root, &ATTRIBUTES, files.join("\0").as_bytes())?;
    let fields: Vec<&str> = answer.split('\0').collect();
    Ok(fields
        .as_chunks()
        .0
        .iter()
        .filter(|[_, _, value]| !UNMARKED.contains(value))
        .map(|[path, ..]| (*path).to_owned())
        .collect())
}
