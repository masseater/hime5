use tsrs_ast::{Node, SourceFile};
use tsrs_core::P;

use crate::facts::Fix;
use crate::jsdoc::{self, Annotation};
use crate::strings::{is_space, trim, trim_end};
use crate::syntax::{self, end_of, index_of, start_of};
use crate::tags::host_of;

const OPEN: &str = "/**";
const CLOSE: &str = "*/";
const LINE: &str = " * ";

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
    format!("@{} {concept}", jsdoc::OWNER_TAG)
}

fn last_block_of(host: P<Node>, file: P<SourceFile>) -> Option<Block> {
    jsdoc::blocks_of(host, file).next_back().map(|block| Block {
        start: index_of(start_of(block, file)),
        end: index_of(end_of(block)),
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

pub fn addition_of(declaration: P<Node>, file: P<SourceFile>, concept: &str) -> Fix {
    let text = file.text();
    let host = host_of(declaration);
    let edit = match last_block_of(host, file) {
        None => new_block(text, index_of(start_of(host, file)), concept),
        Some(block) if text[block.start..block.end].contains('\n') => {
            extended(text, &block, concept)
        }
        Some(block) => widened(text, &block, concept),
    };
    fix_of(file, edit)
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

fn tag_line_in(text: &str, block: &Block) -> Option<Edit> {
    let marker = format!("* @{} ", jsdoc::OWNER_TAG);
    let block_text = &text[block.start..block.end];
    let mut lines = block_text
        .split('\n')
        .filter(|line| trim(line).starts_with(&marker));
    let line = lines.next()?;
    if lines.next().is_some() {
        return None;
    }
    let start = block.start + block_text.find(line)?;
    let end = start + line.len();
    if end == block.end {
        return Some(Edit {
            start: block.start + trim_end(&text[block.start..start]).len(),
            end: end - CLOSE.len(),
            replacement: format!("\n{} ", indent_at(text, block.start)),
        });
    }
    Some(Edit {
        start,
        end: end + 1,
        replacement: String::new(),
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
    } else {
        tag_line_in(text, &block)
    };
    edit.map(|edit| fix_of(file, edit))
}
