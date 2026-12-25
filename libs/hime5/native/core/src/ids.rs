const SOURCE_DIRECTORY: &str = "src";
const INDEX_MODULE: &str = "index";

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

pub fn kebab_of(text: &str) -> String {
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
        .collect::<Vec<_>>()
        .join("-")
}

fn unscoped(package: &str) -> &str {
    if !package.starts_with('@') {
        return package;
    }
    package.split_once('/').map_or(package, |(_, name)| name)
}

fn without_extension(name: &str) -> &str {
    match name.rfind('.') {
        Some(dot) if dot > 0 => &name[..dot],
        _ => name,
    }
}

pub fn concept_id_of(package: &str, module_path: &str, symbol: &str) -> Option<String> {
    let name = kebab_of(symbol);
    if name.is_empty() {
        return None;
    }
    let mut segments: Vec<&str> = module_path.split('/').collect();
    if segments.first() == Some(&SOURCE_DIRECTORY) {
        segments.remove(0);
    }
    if let Some(last) = segments.pop() {
        let module = without_extension(last);
        if module != INDEX_MODULE {
            segments.push(module);
        }
    }
    let mut parts = vec![kebab_of(unscoped(package))];
    parts.extend(segments.into_iter().map(kebab_of));
    parts.push(name);
    parts.retain(|part| !part.is_empty());
    Some(parts.join("."))
}

#[cfg(test)]
mod tests {
    use super::{concept_id_of, kebab_of};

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
            assert_eq!(kebab_of(text), expected, "{text}");
        }
    }

    #[test]
    fn builds_an_id_from_the_package_the_module_and_the_name() {
        assert_eq!(
            concept_id_of(
                "@r_masseater/hime5",
                "src/check-concepts/index.ts",
                "RuleName"
            ),
            Some("hime5.check-concepts.rule-name".to_owned())
        );
        assert_eq!(
            concept_id_of("a", "src/x.test.ts", "Y"),
            Some("a.x-test.y".to_owned())
        );
        assert_eq!(
            concept_id_of("a", "../other/x.ts", "Y"),
            Some("a.other.x.y".to_owned())
        );
        assert_eq!(concept_id_of("a", "x.ts", "$"), None);
    }
}
