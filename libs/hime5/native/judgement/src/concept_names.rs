use hime5_facts::{Concept, Rule, words_of};

use super::finding::Finding;

const WORDS_WITHOUT_MEANING: &[&str] = &[
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "hundred", "thousand", "million", "billion", "none", "empty", "single", "double", "triple",
    "pair", "half", "quarter", "decimal", "hex", "binary", "octal", "first", "second", "third",
    "fourth", "fifth", "last", "next", "prev", "previous", "data", "value", "values", "item",
    "items", "info", "result", "temp", "tmp", "num", "number", "str", "string", "flag", "bool",
    "obj", "object", "arr", "array", "list",
];

fn lacks_meaning(name: &str) -> bool {
    let words = words_of(name);
    !words.is_empty()
        && words
            .iter()
            .all(|word| WORDS_WITHOUT_MEANING.contains(&word.as_str()))
}

fn finding(concept: &Concept) -> Option<Finding<'_>> {
    let Concept {
        id, name, place, ..
    } = concept;
    let last = id.rsplit('.').next().unwrap_or(id);
    let subject = match (lacks_meaning(name), lacks_meaning(last)) {
        (true, true) => format!("The name {name} and the last part of the concept id {id} say"),
        (true, false) => format!("The name {name} says"),
        (false, true) => format!("The last part of the concept id {id} says"),
        (false, false) => return None,
    };
    let message = format!(
        "{subject} only a number, an order or a kind of data. Name the declaration and its concept after what it means, and give each meaning that it is used with a declaration of its own."
    );
    Some(Finding::new(place, Rule::ConceptName, message))
}

pub fn findings<'facts>(concepts: &[&'facts Concept]) -> Vec<Finding<'facts>> {
    concepts
        .iter()
        .filter(|concept| !concept.upstream)
        .filter_map(|concept| finding(concept))
        .collect()
}
