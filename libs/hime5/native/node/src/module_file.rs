use std::path::PathBuf;

const SCHEME: &str = if cfg!(windows) { "file:///" } else { "file://" };

fn byte_at(encoded: &[u8]) -> Option<u8> {
    let digits = std::str::from_utf8(encoded.get(1..3)?).ok()?;
    u8::from_str_radix(digits, 16).ok()
}

pub fn path_of(url: &str) -> Option<PathBuf> {
    let mut rest = url.strip_prefix(SCHEME)?.as_bytes();
    let mut path = Vec::with_capacity(rest.len());
    while let Some(&first) = rest.first() {
        let (byte, length) = if first == b'%' {
            (byte_at(rest)?, 3)
        } else {
            (first, 1)
        };
        path.push(byte);
        rest = &rest[length..];
    }
    String::from_utf8(path).ok().map(PathBuf::from)
}

#[cfg(all(test, unix))]
mod tests {
    use std::path::PathBuf;

    use super::path_of;

    #[test]
    fn reads_the_path_that_node_gives_for_an_addon() {
        assert_eq!(
            path_of("file:///a%20b/%E6%97%A5/hime5.node"),
            Some(PathBuf::from("/a b/日/hime5.node"))
        );
        assert_eq!(path_of("file:///a%2"), None);
        assert_eq!(path_of("node:fs"), None);
    }
}
