use hime5_facts::{CONCEPT_MARKER, Fix};
use tsrs_ast::{Node, SourceFile};
use tsrs_core::P;

use crate::syntax::{
    self, Annotation, end_of, host_of, index_of, is_space, start_of, trim, trim_end,
};

const OPEN: &str = "/**";
const CLOSE: &str = "*/";
const LINE: &str = " * ";
const PROBE: &str = "probe";
const PROBED: &str = "\nconst probed = 0;\n";

struct Edit {
    start: usize,
    end: usize,
    replacement: String,
}

struct Block {
    start: usize,
    end: usize,
}

fn line_start_at(text: &str, offset: usize) -> usize {
    text[..offset].rfind('\n').map_or(0, |index| index + 1)
}

fn indent_at(text: &str, offset: usize) -> &str {
    let prefix = &text[line_start_at(text, offset)..offset];
    if trim(prefix).is_empty() { prefix } else { "" }
}

fn tag_of(concept: &str) -> String {
    format!("{CONCEPT_MARKER} {concept}")
}

fn last_block_of(host: P<Node>, file: P<SourceFile>) -> Option<Block> {
    let end = end_of(syntax::blocks_of(host, file).next_back()?);
    let from = host.pos().expect_source("a parsed node has a start");
    tsrs_scanner::get_leading_comment_ranges(file.text(), from)
        .find(|comment| comment.end() == end)
        .map(|comment| Block {
            start: index_of(comment.pos()),
            end: index_of(end),
        })
}

fn new_block(text: &str, start: usize, concept: &str) -> Edit {
    let indent = indent_at(text, start);
    let before = if trim(&text[line_start_at(text, start)..start]).is_empty() {
        ""
    } else {
        "\n"
    };
    let replacement = format!("{before}{OPEN} {} {CLOSE}\n{indent}", tag_of(concept));
    Edit {
        start,
        end: start,
        replacement,
    }
}

fn widened(text: &str, block: &Block, concept: &str) -> Edit {
    let indent = indent_at(text, block.start);
    let body = trim(&text[block.start + OPEN.len()..block.end - CLOSE.len()]);
    let mut lines = vec![OPEN.to_owned()];
    if !body.is_empty() {
        lines.push(format!("{indent}{LINE}{body}"));
    }
    lines.push(format!("{indent}{LINE}{}", tag_of(concept)));
    lines.push(format!("{indent} {CLOSE}"));
    Edit {
        start: block.start,
        end: block.end,
        replacement: lines.join("\n"),
    }
}

fn extended(text: &str, block: &Block, concept: &str) -> Edit {
    let indent = indent_at(text, block.start);
    let close = block.end - CLOSE.len();
    let closing_line = line_start_at(text, close);
    let tag_line = format!("{indent}{LINE}{}", tag_of(concept));
    let content = trim_end(&text[closing_line..close]);
    if trim(content).is_empty() {
        return Edit {
            start: closing_line,
            end: closing_line,
            replacement: format!("{tag_line}\n"),
        };
    }
    Edit {
        start: closing_line + content.len(),
        end: close,
        replacement: format!("\n{tag_line}\n{indent} "),
    }
}

fn fix_of(file: P<SourceFile>, edit: Edit) -> Fix {
    let offset =
        |index: usize| syntax::utf16_offset(file, u32::try_from(index).unwrap_or(u32::MAX));
    let breaks = file.text().contains("\r\n");
    Fix {
        start: offset(edit.start),
        end: offset(edit.end),
        text: if breaks {
            edit.replacement.replace('\n', "\r\n")
        } else {
            edit.replacement
        },
    }
}

fn inside(text: &str, block: &Block, concept: &str) -> Edit {
    if text[block.start..block.end].contains('\n') {
        extended(text, block, concept)
    } else {
        widened(text, block, concept)
    }
}

pub fn addition_of(declaration: P<Node>, file: P<SourceFile>, concept: &str) -> Fix {
    let text = file.text();
    let host = host_of(declaration);
    let edit = last_block_of(host, file).map_or_else(
        || new_block(text, index_of(start_of(host, file)), concept),
        |block| inside(text, &block, concept),
    );
    fix_of(file, edit)
}

pub fn reads_a_tag_as_text(declaration: P<Node>, file: P<SourceFile>) -> bool {
    let text = file.text();
    last_block_of(host_of(declaration), file).is_some_and(|block| {
        let edit = inside(text, &block, PROBE);
        let edited = format!(
            "{}{}{}{PROBED}",
            &text[block.start..edit.start],
            edit.replacement,
            &text[edit.end..block.end]
        );
        !matches!(
            syntax::first_annotations_in(edited).as_slice(),
            [read] if read.concept == PROBE && !read.described
        )
    })
}

fn trailing_spaces(text: &str) -> usize {
    text.len() - text.trim_start_matches([' ', '\t']).len()
}

fn undecorated(text: &str) -> impl Iterator<Item = char> {
    text.chars()
        .filter(|&character| character != '*' && !is_space(character))
}

fn whole_block(text: &str, block: &Block, host_start: usize) -> Option<Edit> {
    trim(&text[block.end..host_start]).is_empty().then(|| Edit {
        start: block.start,
        end: host_start,
        replacement: String::new(),
    })
}

fn is_decoration(text: &str) -> bool {
    undecorated(text).next().is_none()
}

fn tag_end_in(text: &str, start: usize, concept: &str) -> Option<usize> {
    let named = text[start..].strip_prefix(CONCEPT_MARKER)?;
    let spaced = named.trim_start_matches([' ', '\t']);
    spaced
        .starts_with(concept)
        .then(|| text.len() - spaced.len() + concept.len())
}

fn tag_in(text: &str, block: &Block, annotation: &Annotation) -> Option<Edit> {
    let start = index_of(annotation.start);
    let end = tag_end_in(text, start, &annotation.concept)?;
    let (open, close) = (block.start + OPEN.len(), block.end - CLOSE.len());
    if start < open || end > close {
        return None;
    }
    let line_start = line_start_at(text, start).max(open);
    let line_end = text[end..close].find('\n').map_or(close, |at| end + at);
    let is_alone = is_decoration(&text[line_start..start]) && is_decoration(&text[end..line_end]);
    let kept = trim_end(&text[open..start]).len() + open;
    Some(if !is_alone || line_start == open {
        Edit {
            start: kept,
            end: if is_alone {
                end + trailing_spaces(&text[end..line_end])
            } else {
                end
            },
            replacement: String::new(),
        }
    } else if line_end == close {
        Edit {
            start: trim_end(&text[open..line_start]).len() + open,
            end: close,
            replacement: format!("\n{} ", indent_at(text, block.start)),
        }
    } else {
        Edit {
            start: line_start,
            end: line_end + 1,
            replacement: String::new(),
        }
    })
}

pub fn removal_of(
    declaration: P<Node>,
    file: P<SourceFile>,
    annotations: &[Annotation],
) -> Option<Fix> {
    let text = file.text();
    let host = host_of(declaration);
    let block = last_block_of(host, file)?;
    if annotations.iter().any(|annotation| annotation.described) {
        return None;
    }
    let body = &text[block.start + OPEN.len()..block.end - CLOSE.len()];
    let tags: String = annotations
        .iter()
        .map(|annotation| tag_of(&annotation.concept))
        .collect();
    let edit = if undecorated(body).eq(undecorated(&tags)) {
        whole_block(text, &block, index_of(start_of(host, file)))
    } else if let [annotation] = annotations {
        tag_in(text, &block, annotation)
    } else {
        None
    };
    edit.map(|edit| fix_of(file, edit))
}
