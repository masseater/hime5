use std::rc::Rc;

use hime5_facts::paths::is_test_path;
use tsrs_ast::{Kind, Node, SourceFile};
use tsrs_checker::{SignatureKind, Type};
use tsrs_core::P;

use super::{Reader, Values};
use crate::syntax::{
    self, Annotation, Distinct, Marks, has_split_blocks, is_module_const, is_module_type,
    source_file_of,
};

#[derive(Clone, Copy, Debug)]
pub enum Blocker {
    SharedStatement,
    SplitBlocks,
}

#[derive(Clone, Copy, Debug)]
pub enum TagFault {
    Missing(Option<Blocker>),
    Derived,
    SplitBlocks,
    SeveralIds,
    Described,
}

fn shares_its_statement(declaration: P<Node>) -> bool {
    declaration.kind() == Kind::VariableDeclaration
        && declaration.parent().is_some_and(|list| {
            list.as_variable_declaration_list()
                .declarations
                .nodes()
                .len()
                > 1
        })
}

fn blocker_of(declaration: P<Node>) -> Option<Blocker> {
    if shares_its_statement(declaration) {
        Some(Blocker::SharedStatement)
    } else {
        has_split_blocks(declaration, source_file_of(declaration)).then_some(Blocker::SplitBlocks)
    }
}

impl TagFault {
    pub fn message(self, name: &str, is_const: bool) -> String {
        match self {
            Self::Missing(blocker) => {
                let missing = if is_const {
                    "holds a value, so it names a concept."
                } else {
                    "is a type that no value derives, so it names a concept of its own."
                };
                let advice = match blocker {
                    None => "Write /** @hime5 <concept-id> */ on the line above it.",
                    Some(Blocker::SharedStatement) => {
                        "Its statement declares more than one constant, so one JSDoc block cannot name each of them. Declare it in a statement of its own, and write /** @hime5 <concept-id> */ on the line above it."
                    }
                    Some(Blocker::SplitBlocks) => {
                        "Its JSDoc is split across multiple blocks. Put everything in a single JSDoc block, with @hime5 <concept-id> on a line of its own."
                    }
                };
                format!("{name} {missing} {advice}")
            }
            Self::Derived => {
                let kind = if is_const { "constant" } else { "type" };
                format!(
                    "{name} is derived from an existing concept or library type, so it does not define a new concept. Remove the @hime5 tag from the {kind}."
                )
            }
            Self::SplitBlocks => format!(
                "The JSDoc tags of {name} are split across multiple blocks. Put all tags in a single JSDoc block, one tag per line."
            ),
            Self::SeveralIds => format!(
                "{name} has more than one @hime5 tag, so it names more than one concept. Keep one id."
            ),
            Self::Described => format!(
                "The concept tag of {name} has a description. Write /** @hime5 <concept-id> */ with nothing after the id, and let the id name what the value means."
            ),
        }
    }
}

impl Reader<'_> {
    pub fn marks_of(&mut self, file: P<SourceFile>) -> Marks {
        *self
            .marks
            .entry(file)
            .or_insert_with(|| syntax::marks_in(file))
    }

    pub fn annotations_of(&mut self, node: P<Node>) -> Rc<[Annotation]> {
        if let Some(found) = self.annotations.get(&node) {
            return Rc::clone(found);
        }
        let file = source_file_of(node);
        let found: Rc<[Annotation]> = if self.marks_of(file).concept {
            syntax::annotations_of(node, file).into()
        } else {
            Rc::default()
        };
        self.annotations.insert(node, Rc::clone(&found));
        found
    }

    pub fn distinct_annotations_of(&mut self, node: P<Node>) -> Vec<Distinct> {
        let file = source_file_of(node);
        if !self.marks_of(file).distinct {
            return Vec::new();
        }
        syntax::distinct_annotations_of(node, file)
    }

    fn is_callable(&mut self, t: P<Type>) -> bool {
        if !self.signatures_of(t, SignatureKind::Call).is_empty() {
            return true;
        }
        let never = self.checker.get_never_type();
        self.signatures_of(t, SignatureKind::Construct)
            .iter()
            .any(|&signature| {
                signature.parameters().is_empty()
                    || self.checker.get_type_at_position_exported(signature, 0) != never
            })
    }

    pub fn holds_value(&mut self, declaration: P<Node>) -> bool {
        if let Some(&found) = self.values_held.get(&declaration) {
            return found;
        }
        let found = declaration.name().is_some_and(|name| {
            let t = self.type_at(name);
            !self.is_callable(t)
        });
        self.values_held.insert(declaration, found);
        found
    }

    pub fn is_eligible(&mut self, node: P<Node>) -> bool {
        if is_module_const(node) {
            return self.holds_value(node)
                && !self.is_contracted(node)
                && !self.is_derived_value(node);
        }
        is_module_type(node) && !self.is_derived_type(node)
    }

    pub fn is_derived_target(&mut self, declaration: P<Node>) -> bool {
        if declaration.kind() == Kind::VariableDeclaration {
            return self.is_derived_value(declaration);
        }
        self.is_derived_type(declaration)
    }

    pub fn concept_id_of(&mut self, declaration: P<Node>) -> Option<String> {
        self.annotations_of(declaration)
            .first()
            .filter(|first| !first.concept.is_empty() && !first.described)
            .map(|first| first.concept.clone())
    }

    pub fn distinct_reason_of(&mut self, declaration: P<Node>) -> Option<String> {
        let mut tags = self.distinct_annotations_of(declaration);
        if tags.len() != 1
            || has_split_blocks(declaration, source_file_of(declaration))
            || self.concept_id_of(declaration).is_none()
        {
            return None;
        }
        tags.pop()
            .filter(|tag| !tag.reason.is_empty() && !tag.multiline)
            .map(|tag| tag.reason)
    }

    pub fn owner_values_of(&mut self, declaration: P<Node>) -> Option<Values> {
        let malformed = !self.distinct_annotations_of(declaration).is_empty()
            && self.distinct_reason_of(declaration).is_none();
        if malformed
            || is_test_path(source_file_of(declaration).file_name())
            || self.is_contracted(declaration)
            || self.is_derived_value(declaration)
        {
            return None;
        }
        self.declared_const_values_of(declaration)
    }

    fn has_no_value_sources(&mut self, scope: P<Node>, declaration: P<Node>) -> bool {
        let own = declaration.name().and_then(|name| self.symbol_at(name));
        !self
            .referenced_symbols(scope)
            .iter()
            .any(|&symbol| Some(symbol) != own && self.has_source_values(symbol))
    }

    pub fn raw_values_of(&mut self, declaration: P<Node>) -> Option<Values> {
        match declaration.kind() {
            Kind::VariableDeclaration => {
                if self.is_contracted(declaration) || self.is_derived_value(declaration) {
                    return None;
                }
                let initializer = declaration.initializer()?;
                if !self.has_no_value_sources(initializer, declaration) {
                    return None;
                }
                self.declared_const_values_of(declaration)
            }
            Kind::TypeAliasDeclaration => {
                let type_node = declaration.type_node()?;
                if self.is_derived_type(declaration)
                    || type_node.kind() != Kind::UnionType
                    || !self.has_no_value_sources(type_node, declaration)
                {
                    return None;
                }
                let t = self.type_at(declaration.name()?);
                self.finite_values_of(t)
            }
            _ => None,
        }
    }

    pub fn constant_text_of(&mut self, declaration: P<Node>) -> Option<&'static str> {
        if declaration.kind() != Kind::VariableDeclaration {
            return None;
        }
        let initializer = syntax::unwrapped(declaration.initializer()?);
        if !matches!(
            initializer.kind(),
            Kind::StringLiteral | Kind::NoSubstitutionTemplateLiteral
        ) || self.is_contracted(declaration)
        {
            return None;
        }
        Some(initializer.text()).filter(|text| text.chars().any(char::is_alphanumeric))
    }

    fn format_fault_of(&mut self, declaration: P<Node>) -> Option<TagFault> {
        if has_split_blocks(declaration, source_file_of(declaration)) {
            return Some(TagFault::SplitBlocks);
        }
        let annotations = self.annotations_of(declaration);
        if annotations.len() > 1 {
            return Some(TagFault::SeveralIds);
        }
        annotations
            .iter()
            .any(|tag| tag.described)
            .then_some(TagFault::Described)
    }

    pub fn tag_fault_of(&mut self, declaration: P<Node>) -> Option<TagFault> {
        let is_const = declaration.kind() == Kind::VariableDeclaration;
        if (is_const && !self.holds_value(declaration)) || self.renamed_by(declaration).is_some() {
            return None;
        }
        let is_untagged = self.annotations_of(declaration).is_empty();
        if self.is_eligible(declaration) {
            if is_untagged {
                return Some(TagFault::Missing(blocker_of(declaration)));
            }
            return self.format_fault_of(declaration);
        }
        if is_const && self.is_contracted(declaration) {
            return self.format_fault_of(declaration);
        }
        (!is_untagged).then_some(TagFault::Derived)
    }

    pub fn distinct_problem_of(&mut self, node: P<Node>) -> Option<&'static str> {
        let tags = self.distinct_annotations_of(node);
        if tags.is_empty() {
            return None;
        }
        if !self.is_eligible(node) {
            return Some(
                "@hime5-distinct is only allowed on an un-derived module-scope value const or type.",
            );
        }
        if self.concept_id_of(node).is_none() {
            return Some("@hime5-distinct requires @hime5 <concept-id> in the same block.");
        }
        if tags.len() > 1 || tags.iter().any(|tag| tag.multiline) {
            return Some(
                "Write a single @hime5-distinct <reason> on one line in the same JSDoc block as @hime5.",
            );
        }
        if tags.iter().any(|tag| tag.reason.is_empty()) {
            return Some(
                "@hime5-distinct needs a reason explaining why this value set is a distinct concept.",
            );
        }
        (self.raw_values_of(node).is_none() && self.constant_text_of(node).is_none()).then_some(
            "@hime5-distinct is only allowed on a raw finite value set or a text that another constant also holds.",
        )
    }
}
