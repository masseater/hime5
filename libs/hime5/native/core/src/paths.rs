pub const ROOT: &str = ".";

fn below<'path>(path: &'path str, directory: &str) -> Option<&'path str> {
    path.strip_prefix(directory.trim_end_matches('/'))?
        .strip_prefix('/')
}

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

pub fn parent(path: &str) -> &str {
    let path = path.trim_end_matches('/');
    match path.rfind('/') {
        Some(0) => "/",
        Some(index) => &path[..index],
        None => ROOT,
    }
}

pub fn above(directory: &str) -> Option<&str> {
    Some(parent(directory)).filter(|above| *above != directory && *above != ROOT)
}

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

pub fn join(directory: &str, path: &str) -> String {
    normalized(&format!("{directory}/{path}"))
}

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
