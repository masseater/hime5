pub const ROOT: &str = ".";
pub const NODE_MODULES: &str = "/node_modules/";

fn below<'path>(path: &'path str, directory: &str) -> Option<&'path str> {
    path.strip_prefix(directory.trim_end_matches('/'))?
        .strip_prefix('/')
}

#[must_use]
pub fn relative(from: &str, to: &str) -> String {
    if let Some(inside) = below(to, from) {
        return inside.to_owned();
    }
    let segments = |path: &str| -> Vec<String> {
        path.split('/')
            .filter(|segment| !segment.is_empty())
            .map(str::to_owned)
            .collect()
    };
    let (from, to) = (segments(from), segments(to));
    let shared = from
        .iter()
        .zip(&to)
        .take_while(|(left, right)| left == right)
        .count();
    let ups = std::iter::repeat_n("..", from.len() - shared);
    ups.chain(to[shared..].iter().map(String::as_str))
        .collect::<Vec<_>>()
        .join("/")
}

#[must_use]
pub fn parent(path: &str) -> &str {
    let path = path.trim_end_matches('/');
    match path.rfind('/') {
        Some(0) => "/",
        Some(index) => &path[..index],
        None => ROOT,
    }
}

#[must_use]
pub fn above(directory: &str) -> Option<&str> {
    Some(parent(directory)).filter(|above| *above != directory && *above != ROOT)
}

#[must_use]
pub fn base_name(path: &str) -> &str {
    path.trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or(path)
}

fn normalized(path: &str) -> String {
    let mut kept: Vec<&str> = Vec::new();
    for segment in path.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                kept.pop();
            }
            _ => kept.push(segment),
        }
    }
    format!("/{}", kept.join("/"))
}

fn join(directory: &str, path: &str) -> String {
    normalized(&format!("{directory}/{path}"))
}

#[must_use]
pub fn extension(path: &str) -> Option<&str> {
    let name = base_name(path);
    let dot = name.rfind('.').filter(|dot| *dot > 0)?;
    Some(&name[dot..])
}

fn is_plain(path: &str) -> bool {
    !path.contains('\\')
        && path
            .split('/')
            .all(|segment| !matches!(segment, "" | "." | ".."))
}

#[must_use]
pub fn resolved(root: &str, file: &str, name: &str) -> String {
    let directory = parent(file);
    if is_plain(name) && directory == ROOT {
        return name.to_owned();
    }
    if is_plain(name) && is_plain(directory) {
        return format!("{directory}/{name}");
    }
    let path = join(&format!("{root}/{directory}"), name);
    relative(
        &normalized(&root.replace('\\', "/")),
        &normalized(&path.replace('\\', "/")),
    )
}

#[must_use]
pub fn package_of(file_name: &str) -> &str {
    let after = file_name
        .rfind(NODE_MODULES)
        .map_or(file_name, |index| &file_name[index + NODE_MODULES.len()..]);
    let segments = if after.starts_with('@') { 2 } else { 1 };
    after
        .match_indices('/')
        .nth(segments - 1)
        .map_or(after, |(index, _)| &after[..index])
}

#[must_use]
pub fn is_declaration_path(path: &str) -> bool {
    [".d.ts", ".d.mts", ".d.cts"]
        .iter()
        .any(|suffix| path.ends_with(suffix))
}

#[must_use]
pub fn is_source_path(path: &str) -> bool {
    !is_declaration_path(path)
        && [".ts", ".tsx", ".mts", ".cts"]
            .iter()
            .any(|suffix| path.ends_with(suffix))
}

#[must_use]
pub fn is_test_path(path: &str) -> bool {
    base_name(path).contains(".test.") && is_source_path(path)
}
