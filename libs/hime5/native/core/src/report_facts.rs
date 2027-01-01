use std::borrow::Cow;
use std::rc::Rc;

use rustc_hash::FxHashSet;
use tsrs_ast::{Kind, Node, Symbol};
use tsrs_checker::{Type, TypeFormatFlags};
use tsrs_core::P;

use crate::analysis::Spans;
use crate::consts::literal_value_at;
use crate::facts::{ConceptDetail, LooseLiteral, ReportFacts};
use crate::literals::{expected_owners_of, is_module_specifier, is_name};
use crate::lookup::Lookup;
use crate::owners::{Scan, owned_values};
use crate::project::{Key, Place, Project, ProjectFile, key_of};
use crate::slots::is_value_position;
use crate::strings;
use crate::syntax::{self, source_file_of};
use crate::tags::module_declarations_in;
use crate::value::Value;

const FIELDS: &str = "fields";

fn is_declared_inside(property: P<Symbol>, node: P<Node>) -> bool {
    property.declarations().iter().any(|&declaration| {
        source_file_of(declaration) == source_file_of(node)
            && declaration.pos() >= node.pos()
            && declaration.end() <= node.end()
    })
}

fn spelled_fields_in(node: P<Node>) -> Vec<Cow<'static, str>> {
    let mut found = Vec::new();
    syntax::walk(node, &mut |call| {
        if call.kind() != Kind::CallExpression {
            return;
        }
        let objects = call.arguments().iter();
        for object in objects.filter(|found| found.kind() == Kind::ObjectLiteralExpression) {
            let properties = object.properties().iter();
            let assigned = properties.filter(|found| found.kind() == Kind::PropertyAssignment);
            let names = assigned.filter_map(|property| property.name());
            found.extend(names.map(tsrs_scanner::get_text_of_node));
        }
    });
    let mut seen = FxHashSet::default();
    found.retain(|name| seen.insert(name.clone()));
    found.into_iter().map(Cow::Owned).collect()
}

impl Project<'_> {
    fn has_own_shape(&mut self, t: P<Type>) -> bool {
        !t.is_union() && !self.reader.checker.is_array_like_type_exported(t)
    }

    fn describe(&mut self, properties: Vec<P<Symbol>>, node: P<Node>) -> Vec<String> {
        let mut found: Vec<String> = properties
            .into_iter()
            .map(|property| {
                let t = self.reader.type_of(property);
                let text = self.type_text(t, Some(node));
                format!("{}: {text}", syntax::display_name(property))
            })
            .collect();
        found.sort_by(|left, right| strings::compare(left, right));
        found
    }

    fn type_text(&mut self, t: P<Type>, scope: Option<P<Node>>) -> String {
        let flags = TypeFormatFlags::AllowUniqueESSymbolType
            | TypeFormatFlags::UseAliasDefinedOutsideCurrentScope;
        self.reader
            .checker
            .type_to_string_ex_exported(t, scope, flags, None)
    }

    fn declared_properties_of(&mut self, node: P<Node>, t: P<Type>) -> Vec<P<Symbol>> {
        let properties = self.reader.properties_of(t).iter().copied();
        properties
            .filter(|&property| is_declared_inside(property, node))
            .collect()
    }

    fn type_properties_of(&mut self, node: P<Node>, t: P<Type>) -> Vec<String> {
        if !self.has_own_shape(t) {
            return Vec::new();
        }
        let properties = self.declared_properties_of(node, t);
        self.describe(properties, node)
    }

    fn struct_properties_of(&mut self, node: P<Node>, t: P<Type>) -> Vec<String> {
        let decoded = self.reader.schema_type_of(t);
        let Some(decoded) = decoded.filter(|&decoded| self.has_own_shape(decoded)) else {
            return Vec::new();
        };
        let names: Vec<Cow<'_, str>> = if let Some(fields) = self.reader.property_of(t, FIELDS) {
            let fields = self.reader.type_of(fields);
            let properties = self.declared_properties_of(node, fields);
            properties.into_iter().map(syntax::display_name).collect()
        } else {
            spelled_fields_in(node)
        };
        let properties = names
            .iter()
            .filter_map(|name| self.reader.property_of(decoded, name))
            .collect();
        self.describe(properties, node)
    }

    fn detail_of(&mut self, node: P<Node>) -> Option<ConceptDetail> {
        let annotations = self.reader.annotations_of(node);
        let id = annotations
            .iter()
            .map(|found| &*found.concept)
            .find(|id| !id.is_empty())?;
        if self.reader.is_derived_target(node) {
            return None;
        }
        let name = node.name()?;
        let key = key_of(node)?;
        let t = self.reader.type_at(name);
        let (values, properties) = match node.kind() {
            Kind::InterfaceDeclaration => (None, self.type_properties_of(node, t)),
            Kind::TypeAliasDeclaration => (
                self.reader.finite_values_of(t),
                self.type_properties_of(node, t),
            ),
            _ => (
                self.reader.declared_const_values_of(node),
                self.struct_properties_of(node, t),
            ),
        };
        Some(ConceptDetail {
            concept: self.concept_at(node, key, id),
            values: values.map_or_else(Vec::new, |values| owned_values(&values)),
            properties,
        })
    }

    fn loose_literal_at(
        &mut self,
        lookup: &mut Lookup,
        node: P<Node>,
        value: Value<'static>,
    ) -> Option<LooseLiteral> {
        let expected = self.reader.expected_type_of(node);
        if !expected_owners_of(self, lookup, node, expected, value).is_empty() {
            return None;
        }
        let t = expected.unwrap_or_else(|| {
            let own = self.reader.type_at(node);
            self.reader
                .checker
                .get_base_type_of_literal_type_exported(own)
        });
        let accepted = self.reader.accepted_by(t);
        let is_coincidence = match value {
            Value::Text(text) => accepted.any_text && !is_name(text),
            Value::Number(_) => accepted.any_number,
        };
        if is_coincidence {
            return None;
        }
        let expected_type = self.type_text(t, None);
        let Place { file, line, column } = self.place_of(node);
        Some(LooseLiteral {
            file,
            line,
            column,
            value: value.into(),
            expected_type,
            accepted,
            scope: self.scope_of(source_file_of(node)),
        })
    }

    fn loose_literals(&mut self, scan: &Scan) -> Vec<LooseLiteral> {
        let mut lookup = Lookup::new(&scan.owners);
        let owned: FxHashSet<Key> = scan.owners.iter().map(|owner| owner.key).collect();
        let files = Rc::clone(&self.files);
        let mut found = Vec::new();
        for file in files.iter().filter(|file| !file.is_test) {
            let owners = owner_spans_in(file, &owned);
            for &node in &file.nodes.literals {
                if let Some(value) = literal_value_at(node)
                    && is_value_position(node)
                    && !is_module_specifier(node)
                    && !owners.contain(node, file.source)
                {
                    found.extend(self.loose_literal_at(&mut lookup, node, value));
                }
            }
        }
        found
    }

    pub fn report_facts(&mut self, scan: Scan) -> ReportFacts {
        let files = Rc::clone(&self.files);
        let mut concepts = Vec::new();
        for file in files.iter().filter(|file| !file.is_test) {
            if self.reader.marks_of(file.source).owner {
                for node in module_declarations_in(file.source) {
                    concepts.extend(self.detail_of(node));
                }
            }
        }
        let literals = self.loose_literals(&scan);
        ReportFacts {
            owner_scan: scan.facts,
            concepts,
            literals,
        }
    }
}

fn owner_spans_in(file: &ProjectFile, owned: &FxHashSet<Key>) -> Spans {
    let mut spans = Spans::default();
    for &variable in &file.nodes.variables {
        if key_of(variable).is_some_and(|key| owned.contains(&key)) {
            spans.add(variable, file.source);
        }
    }
    spans
}
