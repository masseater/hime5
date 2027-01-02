use hime5_facts::paths;
use tsrs_ast::{Node, SourceFile};
use tsrs_core::P;

pub fn is_within(node: P<Node>, outer: P<Node>) -> bool {
    source_file_of(node) == source_file_of(outer)
        && node.pos() >= outer.pos()
        && node.end() <= outer.end()
}

pub fn source_file_of(node: P<Node>) -> P<SourceFile> {
    tsrs_ast::get_source_file_of_node(node).expect("every node of a program has a file")
}

pub fn start_of(node: P<Node>, file: P<SourceFile>) -> u32 {
    tsrs_scanner::get_token_pos_of_node(node, file, false)
}

pub fn end_of(node: P<Node>) -> u32 {
    node.end().expect_source("a parsed node has an end")
}

pub fn position_at(file: P<SourceFile>, offset: u32) -> (usize, usize) {
    let (line, character) =
        tsrs_scanner::get_ecma_line_and_utf16_character_of_position(file.get(), offset);
    (line + 1, usize::try_from(character).unwrap_or(0) + 1)
}

pub fn package_of(file: P<SourceFile>) -> &'static str {
    paths::package_of(file.get().file_name())
}

pub fn position_of(node: P<Node>, file: P<SourceFile>) -> (usize, usize) {
    position_at(file, start_of(node, file))
}

pub fn utf16_offset(file: P<SourceFile>, offset: u32) -> u32 {
    file.get_position_map().utf8_to_utf16(offset)
}

pub fn index_of(offset: u32) -> usize {
    usize::try_from(offset).unwrap_or(usize::MAX)
}
