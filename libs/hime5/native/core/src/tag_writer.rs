use std::fs;
use std::io;
use std::path::Path;

use hime5_facts::{Fix, MissingTag, NewTag, Place, ProjectFacts};
use hime5_judgement::{Assignment, Skip, assign_tags};
use rustc_hash::FxHashSet;

const MARK: &str = "\u{FEFF}";

type Assigned<'facts> = (&'facts MissingTag, &'facts NewTag);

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

fn write(path: &Path, tags: &[Assigned<'_>]) -> io::Result<bool> {
    let text = &*tags[0].0.text;
    let stored = fs::read(path)
        .ok()
        .and_then(|bytes| String::from_utf8(bytes).ok());
    let mark = match &stored {
        Some(stored) if stored == text => "",
        Some(stored) if stored.strip_prefix(MARK) == Some(text) => MARK,
        _ => return Ok(false),
    };
    let mut fixes: Vec<&Fix> = tags.iter().map(|(_, tag)| &tag.fix).collect();
    fs::write(path, format!("{mark}{}", fixed(text, &mut fixes)))
        .map_err(|error| io::Error::new(error.kind(), format!("{}: {error}", path.display())))?;
    Ok(true)
}

fn by_text<'facts>(tagged: &[Assigned<'facts>]) -> Vec<Vec<Assigned<'facts>>> {
    let mut groups: Vec<Vec<Assigned<'facts>>> = Vec::new();
    for &tag in tagged {
        let same_file = groups
            .iter_mut()
            .rev()
            .take_while(|group| group[0].0.place.file == tag.0.place.file);
        match same_file
            .into_iter()
            .find(|group| group[0].0.text == tag.0.text)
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
) -> io::Result<Assignment<'facts>> {
    let Assignment {
        mut tagged,
        mut skipped,
    } = assign_tags(facts);
    let mut kept: FxHashSet<&Place> = FxHashSet::default();
    for tags in by_text(&tagged) {
        if !write(&root.join(&*tags[0].0.place.file), &tags)? {
            kept.extend(tags.iter().map(|(missing, _)| &missing.place));
            skipped.extend(
                tags.into_iter()
                    .map(|(missing, _)| (missing, Skip::ChangedOnDisk)),
            );
        }
    }
    tagged.retain(|(missing, _)| !kept.contains(&missing.place));
    skipped.sort_by_key(|(missing, _)| &missing.place);
    Ok(Assignment { tagged, skipped })
}

pub fn format_tagged(Assignment { tagged, skipped }: &Assignment<'_>) -> String {
    let files: FxHashSet<&str> = tagged.iter().map(|(tag, _)| &*tag.place.file).collect();
    let mut lines = vec![
        format!(
            "Tagged {} declaration(s) in {} file(s).",
            tagged.len(),
            files.len()
        ),
        format!("Skipped {} declaration(s):", skipped.len()),
    ];
    lines.extend(skipped.iter().map(|(tag, reason)| {
        format!(
            "- {} {} {}: {reason}",
            tag.place.line_text(),
            tag.name,
            tag.concept().unwrap_or_default()
        )
    }));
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

    use hime5_facts::{Fix, MissingTag, NewTag, Place, ProjectFacts, TagChange, TagProblem};
    use hime5_judgement::Skip;

    use super::write_missing_tags;

    const READ: &str = "export const LIMIT = 1;\n";
    const SAVED_MEANWHILE: &str = "export const LIMIT = 2;\n";
    const TAG: &str = "/** @hime5 app.limit */\n";

    fn missing(file: &str, concept: &str) -> TagProblem {
        let place = Place {
            file: file.into(),
            line: 1,
            column: 14,
        };
        let fix = Fix {
            start: 0,
            end: 0,
            text: TAG.to_owned(),
        };
        TagProblem {
            place: place.clone(),
            message: String::new(),
            change: Some(TagChange::Add(MissingTag {
                place,
                name: "LIMIT".into(),
                text: READ.into(),
                tag: Ok(NewTag {
                    concept: concept.to_owned(),
                    fix,
                }),
            })),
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
            tags: vec![
                missing("kept.ts", "app.kept"),
                missing("tagged.ts", "app.tagged"),
            ],
            ..ProjectFacts::default()
        }];

        let found = write_missing_tags(&root, &facts);
        let texts = [&kept, &tagged].map(fs::read_to_string);
        fs::remove_dir_all(&root).expect("the directory is removed");

        let found = found.expect("the tags are written");
        let [(skipped, Skip::ChangedOnDisk)] = &found.skipped[..] else {
            panic!("one declaration is skipped, because its file changed");
        };
        assert_eq!(&*skipped.place.file, "kept.ts");
        assert_eq!(found.tagged.len(), 1);
        let [kept, tagged] = texts.map(|text| text.expect("the file is read"));
        assert_eq!(kept, SAVED_MEANWHILE);
        assert_eq!(tagged, format!("{TAG}{READ}"));
    }
}
