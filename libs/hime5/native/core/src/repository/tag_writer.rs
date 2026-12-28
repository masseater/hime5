use std::fs;
use std::io;
use std::path::Path;

use rustc_hash::FxHashSet;

use super::finding::compare_places;
use super::tag_fixes::{Assignment, assigned, place_of};
use crate::facts::{Fix, Known, MissingTag, ProjectFacts};

const MARK: &str = "\u{FEFF}";
const CHANGED: Known =
    "the file on disk is no longer the text that was read, so run the command again";

#[derive(Debug)]
pub struct Declaration<'facts> {
    file: &'facts str,
    line: usize,
    name: &'facts str,
    concept: &'facts str,
}

#[derive(Debug)]
pub struct Skipped<'facts> {
    declaration: Declaration<'facts>,
    reason: Known,
}

#[derive(Debug)]
pub struct Tagged<'facts> {
    pub tagged: Vec<Declaration<'facts>>,
    pub skipped: Vec<Skipped<'facts>>,
}

impl<'facts> From<&'facts MissingTag> for Declaration<'facts> {
    fn from(tag: &'facts MissingTag) -> Self {
        Declaration {
            file: &tag.file,
            line: tag.line,
            name: &tag.name,
            concept: &tag.concept,
        }
    }
}

struct Units<'text> {
    text: &'text str,
    byte: usize,
    unit: u32,
}

impl Units<'_> {
    fn byte_at(&mut self, unit: u32) -> usize {
        for character in self.text[self.byte..].chars() {
            if self.unit >= unit {
                break;
            }
            self.unit += character.len_utf16() as u32;
            self.byte += character.len_utf8();
        }
        self.byte
    }
}

fn fixed(text: &str, fixes: &mut [&Fix]) -> String {
    fixes.sort_by_key(|fix| (fix.start, fix.end));
    let mut units = Units {
        text,
        byte: 0,
        unit: 0,
    };
    let mut written = String::with_capacity(text.len() + fixes.len() * 64);
    let mut from = 0;
    for &&Fix {
        start,
        end,
        text: ref replacement,
    } in fixes.iter()
    {
        written.push_str(&text[from..units.byte_at(start)]);
        written.push_str(replacement);
        from = units.byte_at(end);
    }
    written.push_str(&text[from..]);
    written
}

fn write(path: &Path, tags: &[&MissingTag]) -> io::Result<bool> {
    let text = &*tags[0].text;
    let stored = fs::read(path)
        .ok()
        .and_then(|bytes| String::from_utf8(bytes).ok());
    let mark = match &stored {
        Some(stored) if stored == text => "",
        Some(stored) if stored.strip_prefix(MARK) == Some(text) => MARK,
        _ => return Ok(false),
    };
    let mut fixes: Vec<&Fix> = tags.iter().filter_map(|tag| tag.fix.as_ref()).collect();
    fs::write(path, format!("{mark}{}", fixed(text, &mut fixes)))
        .map_err(|error| io::Error::new(error.kind(), format!("{}: {error}", path.display())))?;
    Ok(true)
}

fn by_text<'facts>(tagged: &[&'facts MissingTag]) -> Vec<Vec<&'facts MissingTag>> {
    let mut groups: Vec<Vec<&'facts MissingTag>> = Vec::new();
    for &tag in tagged {
        let same_file = groups
            .iter_mut()
            .rev()
            .take_while(|group| group[0].file == tag.file);
        match same_file
            .into_iter()
            .find(|group| group[0].text == tag.text)
        {
            Some(group) => group.push(tag),
            None => groups.push(vec![tag]),
        }
    }
    groups
}

pub fn write_missing_tags<'facts>(
    root: &Path,
    facts: &'facts [ProjectFacts],
) -> io::Result<Tagged<'facts>> {
    let Assignment {
        mut tagged,
        mut skipped,
    } = assigned(facts);
    let mut kept = FxHashSet::default();
    for tags in by_text(&tagged) {
        if !write(&root.join(&*tags[0].file), &tags)? {
            kept.extend(tags.iter().map(|tag| place_of(tag)));
            skipped.extend(tags.into_iter().map(|tag| (tag, CHANGED)));
        }
    }
    tagged.retain(|tag| !kept.contains(&place_of(tag)));
    skipped.sort_by(|(left, _), (right, _)| compare_places(place_of(left), place_of(right)));
    Ok(Tagged {
        tagged: tagged.into_iter().map(Declaration::from).collect(),
        skipped: skipped
            .into_iter()
            .map(|(tag, reason)| Skipped {
                declaration: tag.into(),
                reason,
            })
            .collect(),
    })
}

pub fn format_tagged(Tagged { tagged, skipped }: &Tagged<'_>) -> String {
    let files: FxHashSet<&str> = tagged.iter().map(|declaration| declaration.file).collect();
    let mut lines = vec![
        format!(
            "Tagged {} declaration(s) in {} file(s).",
            tagged.len(),
            files.len()
        ),
        format!("Skipped {} declaration(s):", skipped.len()),
    ];
    lines.extend(skipped.iter().map(
        |Skipped {
             declaration,
             reason,
         }| {
            let Declaration {
                file,
                line,
                name,
                concept,
            } = declaration;
            format!("- {file}:{line} {name} {concept}: {reason}")
        },
    ));
    lines.extend(
        [
            "",
            "Next, finish both steps before you stop:",
            "1. Run `vp run hime5` and fix every finding it reports, including the skipped declarations above.",
            "2. Run `hime5 report` and merge the similar shapes, equal value sets and owner literals in non-owner positions that it lists, or rename a concept whose id does not name what it means.",
        ]
        .map(str::to_owned),
    );
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::{CHANGED, write_missing_tags};
    use crate::facts::{Fix, MissingTag, ProjectFacts, TagChanges};

    const READ: &str = "export const LIMIT = 1;\n";
    const SAVED_MEANWHILE: &str = "export const LIMIT = 2;\n";
    const TAG: &str = "/** @hime5 app.limit */\n";

    fn missing(file: &str, concept: &str) -> MissingTag {
        MissingTag {
            file: file.into(),
            line: 1,
            column: 14,
            fix: Some(Fix {
                start: 0,
                end: 0,
                text: TAG.to_owned(),
            }),
            name: "LIMIT".into(),
            concept: concept.to_owned(),
            blocker: None,
            text: READ.into(),
        }
    }

    #[test]
    fn leaves_a_file_that_was_saved_after_it_was_read() {
        let root = std::env::temp_dir().join(format!("hime5-tag-writer-{}", std::process::id()));
        fs::create_dir_all(&root).expect("the directory is made");
        let (kept, tagged) = (root.join("kept.ts"), root.join("tagged.ts"));
        fs::write(&kept, SAVED_MEANWHILE).expect("the file is written");
        fs::write(&tagged, READ).expect("the file is written");
        let facts = [ProjectFacts {
            tag_changes: TagChanges {
                missing: vec![
                    missing("kept.ts", "app.kept"),
                    missing("tagged.ts", "app.tagged"),
                ],
                derived: Vec::new(),
            },
            ..ProjectFacts::default()
        }];

        let found = write_missing_tags(&root, &facts);
        let texts = [&kept, &tagged].map(fs::read_to_string);
        fs::remove_dir_all(&root).expect("the directory is removed");

        let found = found.expect("the tags are written");
        let skipped: Vec<_> = found
            .skipped
            .iter()
            .map(|skipped| (skipped.declaration.file, skipped.reason))
            .collect();
        assert_eq!(skipped, [("kept.ts", CHANGED)]);
        assert_eq!(found.tagged.len(), 1);
        let [kept, tagged] = texts.map(|text| text.expect("the file is read"));
        assert_eq!(kept, SAVED_MEANWHILE);
        assert_eq!(tagged, format!("{TAG}{READ}"));
    }
}
