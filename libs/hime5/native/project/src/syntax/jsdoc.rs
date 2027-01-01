use hime5_facts::{CONCEPT_MARKER, DISTINCT_MARKER};
use memchr::memmem;
use tsrs_ast::{Kind, Node, SourceFile};
use tsrs_core::P;

use super::spaces::trim;

#[derive(Debug)]
pub struct Annotation {
    pub concept: String,
    pub described: bool,
}

#[derive(Debug)]
pub struct Distinct {
    pub reason: String,
    pub multiline: bool,
}

#[derive(Clone, Copy)]
pub struct Marks {
    pub concept: bool,
    pub distinct: bool,
}

pub fn marks_in(file: P<SourceFile>) -> Marks {
    let text = file.text().as_bytes();
    let concept = memmem::find(text, CONCEPT_MARKER.as_bytes()).is_some();
    Marks {
        concept,
        distinct: concept && memmem::find(text, DISTINCT_MARKER.as_bytes()).is_some(),
    }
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

fn annotation_in(text: &str) -> Annotation {
    let trimmed = trim(text);
    let gap = trimmed.find([' ', '\t', '\n', '\r', '\u{C}', '\u{B}']);
    let (concept, description) = gap.map_or((trimmed, ""), |index| {
        (&trimmed[..index], trim(&trimmed[index..]))
    });
    Annotation {
        concept: concept.to_owned(),
        described: !description.is_empty(),
    }
}

pub fn annotations_of(node: P<Node>, file: P<SourceFile>) -> Vec<Annotation> {
    let mut found = Vec::new();
    for_each_tag(node, file, &mut |tag| {
        if is_tagged(tag, CONCEPT_MARKER) {
            found.push(annotation_in(&comment_text(tag)));
        }
    });
    found
}

pub fn distinct_annotations_of(node: P<Node>, file: P<SourceFile>) -> Vec<Distinct> {
    let mut found = Vec::new();
    for_each_tag(node, file, &mut |tag| {
        if is_tagged(tag, DISTINCT_MARKER) {
            let raw = comment_text(tag);
            found.push(Distinct {
                reason: trim(&raw).to_owned(),
                multiline: raw.contains('\n'),
            });
        }
    });
    found
}
