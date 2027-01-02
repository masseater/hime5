mod consts;
mod contracts;
mod derivation;
mod exposure;
mod expressions;
mod given;
mod places;
mod slots;
mod tags;
mod traces;
mod written;

use std::rc::Rc;

use hime5_facts::paths::NODE_MODULES;
use hime5_facts::{Accepted, MINIMUM_SET_SIZE, OwnedValue, Value, unique};
use hime5_installed::ModuleFormat;
use rustc_hash::FxHashMap;
use tsrs_ast::{Kind, Node, SourceFile, Symbol, SymbolFlags};
use tsrs_checker::{
    Checker, ContextFlags, LiteralValue, Signature, SignatureKind, Type, TypeFlags, TypeFormatFlags,
};
use tsrs_compiler::Program;
use tsrs_core::{P, RESOLUTION_MODE_COMMON_JS};

pub use self::slots::{
    alias_declaration_of, asserted_annotation_of, describe_slot, is_value_position,
};
pub use self::traces::Paths;
use self::written::Written;
use crate::syntax::{self, Tag};

pub type Values = Rc<[Value<'static>]>;
pub type Symbols = Rc<[P<Symbol>]>;

const SCHEMA_TYPE_PROPERTIES: [&str; 2] = ["Type", "_output"];

#[derive(Clone, Copy, PartialEq, Eq)]
enum Origin {
    Own,
    DefaultLibrary,
    External,
}

pub struct Reader<'checker> {
    checker: &'checker mut Checker,
    program: &'static Program,
    origins: FxHashMap<P<SourceFile>, Origin>,
    referenced: FxHashMap<P<Node>, Symbols>,
    finite: FxHashMap<P<Type>, Option<Values>>,
    sources: FxHashMap<P<Symbol>, Option<Values>>,
    derived_values: FxHashMap<P<Node>, bool>,
    contracted: FxHashMap<P<Node>, bool>,
    derived_types: FxHashMap<P<Node>, bool>,
    values_held: FxHashMap<P<Node>, bool>,
    marked: FxHashMap<P<SourceFile>, bool>,
    tags: FxHashMap<P<Node>, Rc<[Tag]>>,
    entered: Vec<P<Node>>,
    written: FxHashMap<P<Node>, Vec<Written>>,
}

pub fn literal_value_of(t: P<Type>) -> Option<Value<'static>> {
    if !t.is_string_literal() && !t.is_number_literal() {
        return None;
    }
    match t.as_literal_type().value() {
        Some(LiteralValue::String(text)) => Some(Value::Text(text)),
        Some(LiteralValue::Number(number)) => Value::finite(number.0),
        _ => None,
    }
}

fn literals_of(t: P<Type>) -> Vec<Value<'static>> {
    let members = if t.is_union() { t.types() } else { &[t] };
    members
        .iter()
        .copied()
        .filter_map(literal_value_of)
        .collect()
}

fn literal_values_of(types: impl Iterator<Item = P<Type>>) -> Option<Values> {
    let mut values = Vec::new();
    for t in types {
        values.push(literal_value_of(t)?);
    }
    set_of(values)
}

pub fn names_text(t: P<Type>, text: &str) -> bool {
    let members = if t.is_union() { t.types() } else { &[t] };
    members
        .iter()
        .any(|&member| literal_value_of(member) == Some(Value::Text(text)))
}

fn set_of(values: Vec<Value<'static>>) -> Option<Values> {
    let count = values.len();
    let values = unique(values);
    (count >= MINIMUM_SET_SIZE && values.len() == count).then(|| values.into())
}

fn is_present(member: P<Type>) -> bool {
    !member.flags().intersects(TypeFlags::Nullable)
}

fn present_member_of(t: P<Type>) -> P<Type> {
    if !t.is_union() {
        return t;
    }
    let mut present = t
        .types()
        .iter()
        .copied()
        .filter(|&member| is_present(member));
    match (present.next(), present.next()) {
        (Some(only), None) => only,
        _ => t,
    }
}

pub fn literal_union_of(t: P<Type>) -> Option<Values> {
    if !t.is_union() {
        return None;
    }
    literal_values_of(
        t.types()
            .iter()
            .copied()
            .filter(|&member| is_present(member)),
    )
}

pub fn vocabulary_of(t: P<Type>) -> Option<Values> {
    let values = literals_of(t);
    (values.len() >= MINIMUM_SET_SIZE).then(|| values.into())
}

impl<'checker> Reader<'checker> {
    pub fn new(checker: &'checker mut Checker, program: &'static Program) -> Self {
        Reader {
            checker,
            program,
            origins: FxHashMap::default(),
            referenced: FxHashMap::default(),
            finite: FxHashMap::default(),
            sources: FxHashMap::default(),
            derived_values: FxHashMap::default(),
            contracted: FxHashMap::default(),
            derived_types: FxHashMap::default(),
            values_held: FxHashMap::default(),
            marked: FxHashMap::default(),
            tags: FxHashMap::default(),
            entered: Vec::new(),
            written: FxHashMap::default(),
        }
    }

    fn origin_of(&mut self, declaration: P<Node>) -> Origin {
        let file = syntax::source_file_of(declaration);
        let program = self.program;
        *self.origins.entry(file).or_insert_with(|| {
            if program.is_source_file_default_library(file.path()) {
                Origin::DefaultLibrary
            } else if file.file_name().contains(NODE_MODULES)
                || program.is_source_file_from_external_library(file)
            {
                Origin::External
            } else {
                Origin::Own
            }
        })
    }

    pub fn is_external(&mut self, declaration: P<Node>) -> bool {
        self.origin_of(declaration) == Origin::External
    }

    pub fn is_default_library(&mut self, declaration: P<Node>) -> bool {
        self.origin_of(declaration) == Origin::DefaultLibrary
    }

    pub fn is_outside(&mut self, declaration: P<Node>) -> bool {
        self.origin_of(declaration) != Origin::Own
    }

    pub fn resolved(&mut self, symbol: P<Symbol>) -> P<Symbol> {
        if symbol.flags().intersects(SymbolFlags::Alias) && syntax::is_alias_symbol(symbol) {
            return self.checker.get_aliased_symbol(symbol);
        }
        symbol
    }

    pub fn raw_symbol_at(&mut self, node: P<Node>) -> Option<P<Symbol>> {
        self.checker.get_symbol_at_location_exported(node)
    }

    pub fn symbol_at(&mut self, node: P<Node>) -> Option<P<Symbol>> {
        self.raw_symbol_at(node).map(|symbol| self.resolved(symbol))
    }

    pub fn value_symbol_at(&mut self, identifier: P<Node>) -> Option<P<Symbol>> {
        let shorthand = identifier
            .parent()
            .filter(|parent| parent.kind() == Kind::ShorthandPropertyAssignment);
        if shorthand.is_none() {
            return self.symbol_at(identifier);
        }
        self.checker
            .get_shorthand_assignment_value_symbol(shorthand)
            .map(|symbol| self.resolved(symbol))
    }

    pub fn referenced_symbols(&mut self, node: P<Node>) -> Symbols {
        if let Some(found) = self.referenced.get(&node) {
            return Rc::clone(found);
        }
        let mut identifiers = Vec::new();
        if node.kind() == Kind::Identifier {
            identifiers.push(node);
        }
        syntax::walk(node, &mut |child| {
            if child.kind() == Kind::Identifier {
                identifiers.push(child);
            }
        });
        let symbols: Vec<_> = identifiers
            .into_iter()
            .filter_map(|identifier| self.value_symbol_at(identifier))
            .collect();
        let found: Symbols = unique(symbols).into();
        self.referenced.insert(node, Rc::clone(&found));
        found
    }

    pub fn type_at(&mut self, node: P<Node>) -> P<Type> {
        self.checker.get_type_at_location(node)
    }

    pub fn literal_at(&mut self, name: P<Node>) -> Option<Value<'static>> {
        literal_value_of(self.type_at(name))
    }

    pub fn contextual_type(&mut self, node: P<Node>) -> Option<P<Type>> {
        self.checker
            .get_contextual_type_exported(node, ContextFlags::None)
    }

    pub fn contextual_member_of(&mut self, object: P<Node>) -> Option<P<Type>> {
        self.checker
            .get_apparent_type_of_contextual_type(object, ContextFlags::None)
    }

    pub fn declared_type(&mut self, symbol: P<Symbol>) -> P<Type> {
        self.checker.get_declared_type_of_symbol_exported(symbol)
    }

    pub fn type_of(&mut self, symbol: P<Symbol>) -> P<Type> {
        self.checker.get_type_of_symbol_exported(symbol)
    }

    pub fn type_of_symbol_at(&mut self, symbol: P<Symbol>, location: P<Node>) -> Option<P<Type>> {
        self.checker
            .get_type_of_symbol_at_location(symbol, Some(location))
    }

    pub fn exports_of(&mut self, module: P<Symbol>) -> Vec<P<Symbol>> {
        let mut exports = self.checker.get_exports_of_module_exported(module);
        exports.sort_by(|&left, &right| {
            self.checker
                .compare_symbols_exported(Some(left), Some(right))
        });
        exports
    }

    pub fn type_from(&mut self, type_node: P<Node>) -> P<Type> {
        match type_node.kind() {
            Kind::ClassDeclaration | Kind::ClassExpression | Kind::NewExpression => {
                self.type_at(type_node)
            }
            _ => self.checker.get_type_from_type_node_exported(type_node),
        }
    }

    pub fn properties_of(&mut self, t: P<Type>) -> &'static [P<Symbol>] {
        self.checker.get_properties_of_type_exported(t)
    }

    pub fn property_of(&mut self, t: P<Type>, name: &str) -> Option<P<Symbol>> {
        self.checker.get_property_of_type_exported(t, name)
    }

    pub fn signatures_of(&mut self, t: P<Type>, kind: SignatureKind) -> &'static [P<Signature>] {
        self.checker.get_signatures_of_type_exported(t, kind)
    }

    pub fn alias_of(t: P<Type>) -> Option<P<Symbol>> {
        t.alias().and_then(|alias| alias.symbol())
    }

    pub fn property_names_of(&mut self, t: P<Type>) -> Vec<std::borrow::Cow<'static, str>> {
        self.properties_of(t)
            .iter()
            .map(|&property| syntax::display_name(property))
            .collect()
    }

    pub fn schema_type_of(&mut self, t: P<Type>) -> Option<P<Type>> {
        SCHEMA_TYPE_PROPERTIES
            .iter()
            .find_map(|name| self.property_of(t, name))
            .map(|property| self.type_of(property))
    }

    pub fn element_type_of(&mut self, t: P<Type>) -> Option<P<Type>> {
        if !self.checker.is_array_like_type_exported(t) {
            return None;
        }
        let number = self.checker.get_number_type();
        self.checker
            .get_index_info_of_type_exported(t, number)
            .map(|info| info.value_type())
    }

    pub fn module_format_of(&self, file: P<SourceFile>) -> ModuleFormat {
        if self.program.get_default_resolution_mode_for_file(file) == RESOLUTION_MODE_COMMON_JS {
            ModuleFormat::Require
        } else {
            ModuleFormat::Import
        }
    }

    pub fn finite_values_of(&mut self, t: P<Type>) -> Option<Values> {
        if let Some(found) = self.finite.get(&t) {
            return found.clone();
        }
        let found = literal_union_of(t)
            .or_else(|| self.element_type_of(t).and_then(literal_union_of))
            .or_else(|| self.schema_type_of(t).and_then(literal_union_of));
        self.finite.insert(t, found.clone());
        found
    }

    pub fn object_values_of(&mut self, t: P<Type>) -> Option<Values> {
        let properties = self.properties_of(t);
        if properties.len() < MINIMUM_SET_SIZE {
            return None;
        }
        let mut types = Vec::with_capacity(properties.len());
        for &property in properties {
            let t = self.type_of(property);
            literal_value_of(t)?;
            types.push(t);
        }
        literal_values_of(types.into_iter())
    }

    pub fn accepted_by(&mut self, t: P<Type>) -> Accepted {
        let t = if t.flags().intersects(TypeFlags::Instantiable) {
            let constraint = self.checker.get_base_constraint_of_type_exported(t);
            constraint.unwrap_or_else(|| self.checker.get_unknown_type())
        } else {
            t
        };
        let string = self.checker.get_string_type();
        let number = self.checker.get_number_type();
        let members = if t.is_union() { t.types() } else { &[t] };
        Accepted::new(
            self.checker.is_type_assignable_to_exported(string, t),
            self.checker.is_type_assignable_to_exported(number, t),
            members
                .iter()
                .filter_map(|&member| literal_value_of(member))
                .map(OwnedValue::from)
                .collect(),
        )
    }

    pub fn has_finite_context(&mut self, node: P<Node>) -> bool {
        let own = self.type_at(node);
        self.contextual_type(node)
            .is_some_and(|t| t != own && self.finite_values_of(t).is_some())
    }

    pub fn has_own_shape(&mut self, t: P<Type>) -> bool {
        !t.is_union() && !self.checker.is_array_like_type_exported(t)
    }

    pub fn is_same_type(&mut self, local: P<Type>, library: P<Type>) -> bool {
        library != self.checker.get_any_type()
            && library != self.checker.get_unknown_type()
            && self.checker.is_type_assignable_to_exported(local, library)
            && self.checker.is_type_assignable_to_exported(library, local)
    }

    pub fn is_global_type(&mut self, name: &str) -> bool {
        self.checker
            .resolve_name_exported(name, None, SymbolFlags::Type, false)
            .is_some_and(|symbol| {
                let declarations = symbol.declarations();
                syntax::declares_a_type(declarations)
                    && !syntax::spells_its_name(declarations, name)
                    && declarations
                        .iter()
                        .all(|&declaration| self.is_outside(declaration))
            })
    }

    pub fn type_text(&mut self, t: P<Type>, scope: Option<P<Node>>) -> String {
        let flags = TypeFormatFlags::AllowUniqueESSymbolType
            | TypeFormatFlags::UseAliasDefinedOutsideCurrentScope;
        self.checker
            .type_to_string_ex_exported(t, scope, flags, None)
    }

    pub fn widened_type_at(&mut self, literal: P<Node>) -> P<Type> {
        let own = self.type_at(literal);
        self.checker.get_base_type_of_literal_type_exported(own)
    }

    pub fn has_concepts(&mut self) -> bool {
        let files = self.program.get_source_files();
        files.iter().any(|&file| self.is_marked(file))
    }

    pub fn source_files(&self) -> &'static [P<SourceFile>] {
        self.program.get_source_files()
    }

    pub fn is_object_type(&mut self, t: P<Type>) -> bool {
        !t.is_union()
            && !t.flags().intersects(TypeFlags::Literal)
            && self.checker.get_apparent_type_exported(t) == t
            && !self.properties_of(t).is_empty()
    }

    pub fn signature_declaration(&mut self, call: P<Node>) -> Option<P<Node>> {
        self.checker
            .get_resolved_signature_exported(call)
            .declaration()
    }
}
