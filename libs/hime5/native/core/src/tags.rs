use std::rc::Rc;

use tsrs_ast::{Kind, ModifierFlags, Node, SourceFile};
use tsrs_checker::{SignatureKind, Type};
use tsrs_core::P;

use crate::jsdoc::{self, Annotation, DISTINCT_MARKER, Distinct, Marks, OWNER_MARKER};
use crate::reader::{Reader, Values};
use crate::strings;
use crate::syntax::{self, source_file_of};

pub const CONCEPT_TAG_RULE: &str = "concept-tag";

fn module_list_of(declaration: P<Node>) -> Option<P<Node>> {
    if declaration.kind() != Kind::VariableDeclaration
        || declaration
            .name()
            .is_none_or(|name| name.kind() != Kind::Identifier)
    {
        return None;
    }
    let list = declaration
        .parent()
        .filter(|list| list.kind() == Kind::VariableDeclarationList)?;
    let statement = list
        .parent()
        .filter(|parent| parent.kind() == Kind::VariableStatement)?;
    statement
        .parent()
        .filter(|parent| parent.kind() == Kind::SourceFile)?;
    tsrs_ast::is_var_const(list).then_some(statement)
}

pub fn is_module_const(node: P<Node>) -> bool {
    module_list_of(node).is_some_and(|statement| {
        !statement
            .modifier_flags()
            .intersects(ModifierFlags::Ambient)
    })
}

pub fn is_declaration_const(node: P<Node>) -> bool {
    module_list_of(node).is_some() && source_file_of(node).is_declaration_file()
}

pub fn is_module_type(node: P<Node>) -> bool {
    matches!(
        node.kind(),
        Kind::InterfaceDeclaration | Kind::TypeAliasDeclaration
    ) && node
        .parent()
        .is_some_and(|parent| parent.kind() == Kind::SourceFile)
        && node.type_parameters().is_empty()
}

pub fn module_declarations_in(file: P<SourceFile>) -> Vec<P<Node>> {
    let mut found = Vec::new();
    for &statement in file.statements().nodes() {
        if statement.kind() == Kind::VariableStatement {
            let list = statement.as_variable_statement().declaration_list;
            let declarations = list.as_variable_declaration_list().declarations.nodes();
            found.extend(
                declarations
                    .iter()
                    .copied()
                    .filter(|&node| is_module_const(node)),
            );
        } else if is_module_type(statement) {
            found.push(statement);
        }
    }
    found
}

pub fn host_of(declaration: P<Node>) -> P<Node> {
    if declaration.kind() == Kind::VariableDeclaration {
        return declaration
            .parent()
            .and_then(|list| list.parent())
            .expect("a module constant has a statement");
    }
    declaration
}

pub fn has_split_blocks(declaration: P<Node>, file: P<SourceFile>) -> bool {
    jsdoc::blocks_of(host_of(declaration), file)
        .nth(1)
        .is_some()
}

pub const fn is_annotatable(kind: Kind) -> bool {
    matches!(
        kind,
        Kind::VariableDeclaration
            | Kind::FunctionDeclaration
            | Kind::ClassDeclaration
            | Kind::InterfaceDeclaration
            | Kind::TypeAliasDeclaration
            | Kind::EnumDeclaration
            | Kind::PropertySignature
            | Kind::PropertyAssignment
            | Kind::PropertyDeclaration
    )
}

impl Reader<'_> {
    pub fn marks_of(&mut self, file: P<SourceFile>) -> Marks {
        *self.marks.entry(file).or_insert_with(|| {
            let owner = strings::contains(file.text(), OWNER_MARKER);
            Marks {
                owner,
                distinct: owner && strings::contains(file.text(), DISTINCT_MARKER),
            }
        })
    }

    pub fn annotations_of(&mut self, node: P<Node>) -> Rc<[Annotation]> {
        if let Some(found) = self.annotations.get(&node) {
            return Rc::clone(found);
        }
        let file = source_file_of(node);
        let found: Rc<[Annotation]> = if self.marks_of(file).owner {
            jsdoc::annotations_of(node, file).into()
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
        jsdoc::distinct_annotations_of(node, file)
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
            || syntax::is_test_path(source_file_of(declaration).file_name())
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

    pub fn lacks_tag(&mut self, declaration: P<Node>) -> bool {
        self.is_eligible(declaration) && self.annotations_of(declaration).is_empty()
    }

    fn format_problem_of(&mut self, declaration: P<Node>, name: &str) -> Option<String> {
        if has_split_blocks(declaration, source_file_of(declaration)) {
            return Some(format!(
                "The JSDoc tags of {name} are split across multiple blocks. Put all tags in a single JSDoc block, one tag per line."
            ));
        }
        let annotations = self.annotations_of(declaration);
        if annotations.len() > 1 {
            return Some(format!(
                "{name} has more than one @hime5 tag, so it names more than one concept. Keep one id."
            ));
        }
        annotations.iter().any(|tag| tag.described).then(|| {
            format!(
                "The concept tag of {name} has a description. Write /** @hime5 <concept-id> */ with nothing after the id, and let the id name what the value means."
            )
        })
    }

    pub fn tag_problem_of(&mut self, declaration: P<Node>) -> Option<String> {
        let is_const = declaration.kind() == Kind::VariableDeclaration;
        if is_const && !self.holds_value(declaration) {
            return None;
        }
        let name = declaration.name()?.text();
        if self.is_eligible(declaration) {
            if !self.annotations_of(declaration).is_empty() {
                return self.format_problem_of(declaration, name);
            }
            let missing = if is_const {
                "holds a value, so it names a concept."
            } else {
                "is a type that no value derives, so it names a concept of its own."
            };
            return Some(format!(
                "{name} {missing} Write /** @hime5 <concept-id> */ on the line above it."
            ));
        }
        if is_const && self.is_contracted(declaration) {
            return self.format_problem_of(declaration, name);
        }
        if self.annotations_of(declaration).is_empty() {
            return None;
        }
        let kind = if is_const { "constant" } else { "type" };
        Some(format!(
            "{name} is derived from an existing concept or library type, so it does not define a new concept. Remove the @hime5 tag from the {kind}."
        ))
    }

    pub fn tags_derived_declaration(&mut self, declaration: P<Node>) -> bool {
        !self.is_eligible(declaration)
            && (declaration.kind() != Kind::VariableDeclaration
                || (self.holds_value(declaration) && !self.is_contracted(declaration)))
            && !self.annotations_of(declaration).is_empty()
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
        self.raw_values_of(node).is_none().then_some(
            "@hime5-distinct is only allowed on a raw finite value set that overlaps another owner.",
        )
    }
}
