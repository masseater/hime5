#[derive(Clone, Copy, PartialEq, Eq)]
enum Class {
    Lower,
    Upper,
    Letter,
    Number,
    Mark,
    Other,
}

fn class_of(character: char) -> Class {
    if character.is_ascii() {
        return match character {
            'a'..='z' => Class::Lower,
            'A'..='Z' => Class::Upper,
            '0'..='9' => Class::Number,
            _ => Class::Other,
        };
    }
    if character.is_numeric() {
        Class::Number
    } else if character.is_uppercase() {
        Class::Upper
    } else if character.is_lowercase() {
        Class::Lower
    } else if tsrs_scanner::is_identifier_start(character.into()) {
        Class::Letter
    } else if tsrs_scanner::is_identifier_part(character.into()) {
        Class::Mark
    } else {
        Class::Other
    }
}

fn after_marks(classes: &[Class], mut at: usize) -> usize {
    while classes.get(at) == Some(&Class::Mark) {
        at += 1;
    }
    at
}

fn starts_a_word(classes: &[Class], at: usize) -> bool {
    if classes[at] != Class::Upper || at == 0 {
        return false;
    }
    let mut before = at - 1;
    while before > 0 && classes[before] == Class::Mark {
        before -= 1;
    }
    match classes[before] {
        Class::Lower | Class::Number => true,
        Class::Upper => classes.get(after_marks(classes, at + 1)) == Some(&Class::Lower),
        _ => false,
    }
}

#[must_use]
pub fn words_of(text: &str) -> Vec<String> {
    let characters: Vec<char> = text.chars().collect();
    let classes: Vec<Class> = characters
        .iter()
        .map(|&character| class_of(character))
        .collect();
    let mut words: Vec<String> = Vec::new();
    let mut ended = true;
    for (at, &character) in characters.iter().enumerate() {
        if classes[at] == Class::Other {
            ended = true;
            continue;
        }
        if ended || starts_a_word(&classes, at) {
            words.push(String::new());
            ended = false;
        }
        if let Some(word) = words.last_mut() {
            word.push(character);
        }
    }
    words
        .iter()
        .map(|word| word.to_uppercase().to_lowercase())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::words_of;

    #[test]
    fn splits_names_like_the_effect_case_helpers() {
        let cases = [
            ("OWNER_TAG", "owner-tag"),
            ("HTTPServer", "http-server"),
            ("projectFacts2Json", "project-facts2-json"),
            ("v2API", "v2-api"),
            ("_private$", "private"),
            ("値Set", "値set"),
            ("$", ""),
            ("a.test", "a-test"),
        ];
        for (text, expected) in cases {
            assert_eq!(words_of(text).join("-"), expected, "{text}");
        }
    }
}
