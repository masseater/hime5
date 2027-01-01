use std::rc::Rc;

use rustc_hash::FxHashMap;
use tsrs_ast::{Kind, Node, SourceFile, Symbol, SymbolFlags};
use tsrs_checker::{
    Checker, ContextFlags, LiteralValue, Signature, SignatureKind, Type, TypeFlags,
};
use tsrs_compiler::Program;
use tsrs_core::P;

use crate::facts::Accepted;
use crate::jsdoc::{Annotation, Marks};
use crate::syntax::{self, NODE_MODULES};
use crate::value::{OwnedValue, Value};

pub type Values = Rc<[Value<'static>]>;
pub type Symbols = Rc<[P<Symbol>]>;

const SCHEMA_TYPE_PROPERTIES: [&str; 2] = ["Type", "_output"];
const MINIMUM_SET_SIZE: usize = 2;

pub struct Vocabulary {
    pub values: Values,
    pub admits_unnamed: bool,
}

#[derive(Clone, Copy)]
pub struct Origin {
    pub default_library: bool,
    pub external: bool,
}

pub struct Reader<'checker> {
    pub checker: &'checker mut Checker,
    pub program: &'static Program,
    origins: FxHashMap<P<SourceFile>, Origin>,
    referenced: FxHashMap<P<Node>, Symbols>,
    finite: FxHashMap<P<Type>, Option<Values>>,
    pub(crate) sources: FxHashMap<P<Symbol>, Option<Values>>,
    pub(crate) derived_values: FxHashMap<P<Node>, bool>,
    pub(crate) contracted: FxHashMap<P<Node>, bool>,
    pub(crate) derived_types: FxHashMap<P<Node>, bool>,
    pub(crate) values_held: FxHashMap<P<Node>, bool>,
    pub(crate) marks: FxHashMap<P<SourceFile>, Marks>,
    pub(crate) annotations: FxHashMap<P<Node>, Rc<[Annotation]>>,
}

fn literal_value_of(t: P<Type>) -> Option<Value<'static>> {
    if !t.is_string_literal() && !t.is_number_literal() {
        return None;
    }
    match t.as_literal_type().value() {
        Some(LiteralValue::String(text)) => Some(Value::Text(text)),
        Some(LiteralValue::Number(number)) => Some(Value::Number(number.0)),
        _ => None,
    }
}

fn literal_values_of(types: impl Iterator<Item = P<Type>>) -> Option<Values> {
    let mut values = Vec::new();
    for t in types {
        values.push(literal_value_of(t)?);
    }
    let count = values.len();
    let values = syntax::unique(values);
    (count >= MINIMUM_SET_SIZE && values.len() == count).then(|| values.into())
}

pub fn literal_union_of(t: P<Type>) -> Option<Values> {
    if !t.is_union() {
        return None;
    }
    let is_present = |member: &P<Type>| !member.flags().intersects(TypeFlags::Nullable);
    literal_values_of(t.types().iter().copied().filter(is_present))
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
            marks: FxHashMap::default(),
            annotations: FxHashMap::default(),
        }
    }

    pub fn origin_of(&mut self, file: P<SourceFile>) -> Origin {
        let program = self.program;
        *self.origins.entry(file).or_insert_with(|| {
            let default_library = program.is_source_file_default_library(file.path());
            Origin {
                default_library,
                external: !default_library
                    && (file.file_name().contains(NODE_MODULES)
                        || program.is_source_file_from_external_library(file)),
            }
        })
    }

    pub fn is_external(&mut self, declaration: P<Node>) -> bool {
        self.origin_of(syntax::source_file_of(declaration)).external
    }

    pub fn is_default_library(&mut self, declaration: P<Node>) -> bool {
        self.origin_of(syntax::source_file_of(declaration))
            .default_library
    }

    pub fn is_outside(&mut self, declaration: P<Node>) -> bool {
        let origin = self.origin_of(syntax::source_file_of(declaration));
        origin.default_library || origin.external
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
            .filter_map(|identifier| self.symbol_at(identifier))
            .collect();
        let found: Symbols = syntax::unique(symbols).into();
        self.referenced.insert(node, Rc::clone(&found));
        found
    }

    pub fn type_at(&mut self, node: P<Node>) -> P<Type> {
        self.checker.get_type_at_location(node)
    }

    pub fn contextual_type(&mut self, node: P<Node>) -> Option<P<Type>> {
        self.checker
            .get_contextual_type_exported(node, ContextFlags::None)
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
        self.checker.get_type_from_type_node_exported(type_node)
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

    fn element_type_of(&mut self, t: P<Type>) -> Option<P<Type>> {
        if !self.checker.is_array_like_type_exported(t) {
            return None;
        }
        let number = self.checker.get_number_type();
        self.checker
            .get_index_info_of_type_exported(t, number)
            .map(|info| info.value_type())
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

    pub fn finite_or_object_values_of(&mut self, t: P<Type>) -> Option<Values> {
        self.finite_values_of(t)
            .or_else(|| self.object_values_of(t))
    }

    pub fn vocabulary_of(&self, t: P<Type>) -> Option<Vocabulary> {
        if !t.is_union() {
            return None;
        }
        let undefined = self.checker.get_undefined_type();
        let null = self.checker.get_null_type();
        let mut members = 0;
        let mut values = Vec::new();
        for &member in t.types() {
            if member != undefined && member != null {
                members += 1;
                values.extend(literal_value_of(member));
            }
        }
        (values.len() >= MINIMUM_SET_SIZE).then(|| Vocabulary {
            admits_unnamed: values.len() != members,
            values: values.into(),
        })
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
        Accepted {
            any_text: self.checker.is_type_assignable_to_exported(string, t),
            any_number: self.checker.is_type_assignable_to_exported(number, t),
            values: members
                .iter()
                .filter_map(|&member| literal_value_of(member))
                .map(OwnedValue::from)
                .collect(),
        }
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
