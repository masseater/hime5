use hime5_facts::{paths, words_of};

const SOURCE_DIRECTORY: &str = "src";
const INDEX_MODULE: &str = "index";

fn kebab_of(text: &str) -> String {
    words_of(text).join("-")
}

fn unscoped(package: &str) -> &str {
    if !package.starts_with('@') {
        return package;
    }
    package.split_once('/').map_or(package, |(_, name)| name)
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
        let module = &last[..last.len() - paths::extension(last).map_or(0, str::len)];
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
    use super::concept_id_of;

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
