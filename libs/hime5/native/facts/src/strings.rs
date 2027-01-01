#[must_use]
pub fn is_name(text: &str) -> bool {
    text.len() >= 2
        && text.bytes().all(|byte| {
            byte.is_ascii_alphanumeric()
                || matches!(byte, b'_' | b'@' | b'.' | b'#' | b'/' | b':' | b'$' | b'-')
        })
}
