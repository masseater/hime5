use hime5_facts::CONCEPT_MARKER;
use memchr::memmem;
use tsrs_ast::{ExternalModuleIndicatorOptions, Kind, Node, SourceFile, SourceFileParseOptions};
use tsrs_core::tspath::Path;
use tsrs_core::{P, ScriptKind};

use super::spaces::trim;

const READ_FILE: &str = "/read.ts";

#[derive(Debug)]
pub struct Annotation {
    pub start: u32,
    pub concept: String,
    pub described: bool,
}

pub fn is_marked(file: P<SourceFile>) -> bool {
    memmem::find(file.text().as_bytes(), CONCEPT_MARKER.as_bytes()).is_some()
}

pub fn blocks_of(node: P<Node>, file: P<SourceFile>) -> impl DoubleEndedIterator<Item = P<Node>> {
    node.jsdoc(Some(file.get()))
        .iter()
        .copied()
        .filter(|block| block.kind() == Kind::JSDoc)
}

fn initializer_of(node: P<Node>) -> Option<P<Node>> {
    match node.kind() {
        Kind::BindingElement
        | Kind::EnumMember
        | Kind::Parameter
        | Kind::PropertyAssignment
        | Kind::PropertyDeclaration
        | Kind::PropertySignature
        | Kind::VariableDeclaration => node.initializer(),
        _ => None,
    }
}

fn for_each_tag(node: P<Node>, file: P<SourceFile>, visit: &mut impl FnMut(P<Node>)) {
    let mut contribute = |host: P<Node>| {
        if let Some(block) = blocks_of(host, file).next_back()
            && let Some(tags) = block.as_jsdoc().tags()
        {
            tags.nodes().iter().copied().for_each(&mut *visit);
        }
    };
    if let Some(initializer) = initializer_of(node) {
        contribute(initializer);
    }
    let mut location = Some(node);
    while let Some(host) = location.filter(|host| host.parent().is_some()) {
        contribute(host);
        if matches!(host.kind(), Kind::Parameter | Kind::TypeParameter) {
            break;
        }
        location = tsrs_ast::get_next_jsdoc_comment_location(host);
    }
}

fn entity_text(name: P<Node>) -> String {
    match name.kind() {
        Kind::QualifiedName => {
            let qualified = name.as_qualified_name();
            format!(
                "{}.{}",
                entity_text(qualified.left),
                entity_text(qualified.right)
            )
        }
        Kind::PropertyAccessExpression => format!(
            "{}.{}",
            name.expression().map_or_else(String::new, entity_text),
            name.name().map_or_else(String::new, entity_text)
        ),
        Kind::ThisKeyword => "this".to_owned(),
        _ if name.pos() == name.end() => name.text().to_owned(),
        _ => tsrs_scanner::get_text_of_node(name),
    }
}

fn link_text(kind: &str, name: Option<P<Node>>, text: &str) -> String {
    let space = if name.is_some() && (text.is_empty() || text.starts_with("://")) {
        ""
    } else {
        " "
    };
    format!(
        "{{@{kind} {}{space}{text}}}",
        name.map_or_else(String::new, entity_text)
    )
}

fn part_text(part: P<Node>) -> String {
    match part.kind() {
        Kind::JSDocLink => link_text("link", part.as_jsdoc_link().name(), part.text()),
        Kind::JSDocLinkCode => link_text("linkcode", part.as_jsdoc_link_code().name(), part.text()),
        Kind::JSDocLinkPlain => {
            link_text("linkplain", part.as_jsdoc_link_plain().name(), part.text())
        }
        _ => part.text().to_owned(),
    }
}

fn comment_text(tag: P<Node>) -> String {
    tag.comments().iter().map(|&part| part_text(part)).collect()
}

fn is_tagged(tag: P<Node>, marker: &str) -> bool {
    marker.strip_prefix('@') == Some(tag.tag_name().text())
}

fn annotation_of(tag: P<Node>) -> Annotation {
    let text = comment_text(tag);
    let trimmed = trim(&text);
    let gap = trimmed.find([' ', '\t', '\n', '\r', '\u{C}', '\u{B}']);
    let (concept, description) = gap.map_or((trimmed, ""), |index| {
        (&trimmed[..index], trim(&trimmed[index..]))
    });
    Annotation {
        start: tag.pos().expect_source("a parsed tag has a start"),
        concept: concept.to_owned(),
        described: !description.is_empty(),
    }
}

pub fn annotations_of(node: P<Node>, file: P<SourceFile>) -> Vec<Annotation> {
    let mut found = Vec::new();
    for_each_tag(node, file, &mut |tag| {
        if is_tagged(tag, CONCEPT_MARKER) {
            found.push(annotation_of(tag));
        }
    });
    found
}

pub fn first_annotations_in(text: String) -> Vec<Annotation> {
    let options = SourceFileParseOptions {
        file_name: READ_FILE.to_owned(),
        path: Path(READ_FILE.into()),
        external_module_indicator_options: ExternalModuleIndicatorOptions::default(),
    };
    let file = tsrs_parser::parse_source_file_owned(options, text, ScriptKind::TS);
    file.statements()
        .nodes()
        .first()
        .map_or_else(Vec::new, |&statement| annotations_of(statement, file))
}
