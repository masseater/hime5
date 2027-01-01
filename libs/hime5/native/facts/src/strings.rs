use std::cmp::Ordering;

#[must_use]
pub fn compare(left: &str, right: &str) -> Ordering {
    if left.is_ascii() && right.is_ascii() {
        return left.cmp(right);
    }
    left.encode_utf16().cmp(right.encode_utf16())
}

#[must_use]
pub fn is_name(text: &str) -> bool {
    text.len() >= 2
        && text.bytes().all(|byte| {
            byte.is_ascii_alphanumeric()
                || matches!(byte, b'_' | b'@' | b'.' | b'#' | b'/' | b':' | b'$' | b'-')
        })
}
