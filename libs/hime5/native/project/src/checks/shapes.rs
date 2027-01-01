use hime5_facts::{CopyProblem, Rule};
use rustc_hash::FxHashMap;
use tsrs_ast::{Kind, Node, Symbol};
use tsrs_checker::Type;
use tsrs_core::P;

use super::sites::enclosing_declaration_of;
use super::{copy_of, list_candidates};
use crate::concepts::{Project, ProjectFile};
use crate::library::{Libraries, Library, Shape};
use crate::reader::{Reader, alias_declaration_of, describe_slot};
use crate::syntax::{self, source_file_of};

const MINIMUM_PROPERTIES: usize = 3;

struct ShapeSite {
    node: P<Node>,
    t: P<Type>,
}

struct Local {
    name: std::borrow::Cow<'static, str>,
    t: P<Type>,
}

struct ShapeFlow {
    declaration: P<Node>,
    target: String,
}

fn augments_a_module(node: P<Node>) -> bool {
    node.parent()
        .filter(|block| block.kind() == Kind::ModuleBlock)
        .and_then(|block| block.parent())
        .is_some_and(|module| {
            module.kind() == Kind::ModuleDeclaration
                && module
                    .name()
                    .is_some_and(|name| name.kind() == Kind::StringLiteral)
        })
}

fn is_plain_shape(node: P<Node>) -> bool {
    match node.kind() {
        Kind::InterfaceDeclaration => !syntax::is_generic(node) && !augments_a_module(node),
        Kind::TypeAliasDeclaration => {
            !syntax::is_generic(node)
                && node
                    .type_node()
                    .is_some_and(|body| body.kind() == Kind::TypeLiteral)
        }
        _ => false,
    }
}

fn declaration_holding(shape: P<Node>) -> Option<P<Node>> {
    if syntax::is_module_type(shape) {
        Some(shape)
    } else {
        enclosing_declaration_of(shape)
    }
}

fn union_literals_of(node: P<Node>) -> Vec<P<Node>> {
    if node.kind() != Kind::TypeAliasDeclaration || syntax::is_generic(node) {
        return Vec::new();
    }
    node.type_node()
        .filter(|body| body.kind() == Kind::UnionType)
        .map_or_else(Vec::new, |body| {
            let members = body
                .as_union_type_node()
                .union_or_intersection_type_node_base
                .types;
            members
                .nodes()
                .iter()
                .copied()
                .filter(|member| member.kind() == Kind::TypeLiteral)
                .collect()
        })
}

impl Reader<'_> {
    fn schema_shape_of(&mut self, node: P<Node>) -> Option<P<Type>> {
        let t = self.type_at(node);
        let schema = self.schema_type_of(t)?;
        self.is_object_type(schema).then_some(schema)
    }

    fn shape_sites_at(&mut self, node: P<Node>, found: &mut Vec<ShapeSite>) {
        if is_plain_shape(node) {
            if let Some(name) = node.name() {
                let t = self.type_at(name);
                found.push(ShapeSite { node, t });
            }
        } else if node.kind() == Kind::CallExpression
            && let Some(t) = self.schema_shape_of(node)
        {
            found.push(ShapeSite { node, t });
        }
        for member in union_literals_of(node) {
            let t = self.type_from(member);
            found.push(ShapeSite { node: member, t });
        }
    }

    fn locals_of(&mut self, properties: &[P<Symbol>]) -> Vec<Local> {
        properties
            .iter()
            .map(|&property| Local {
                name: syntax::display_name(property),
                t: self.type_of(property),
            })
            .collect()
    }

    fn has_type(&mut self, property: P<Symbol>, local: P<Type>) -> bool {
        let t = self.type_of(property);
        self.is_same_type(local, t)
    }

    fn matches_shape(&mut self, locals: &[Local], shape: &Shape) -> bool {
        let Some(t) = shape.type_in(self) else {
            return false;
        };
        let package = shape.package();
        locals.iter().all(|local| {
            self.property_of(t, &local.name).is_some_and(|library| {
                library
                    .declarations()
                    .iter()
                    .any(|&declaration| syntax::package_of(source_file_of(declaration)) == package)
                    && self.has_type(library, local.t)
            })
        })
    }

    fn matches_slot(&mut self, local: P<Type>, slot: P<Type>) -> bool {
        if !self.is_object_type(local) || !self.is_object_type(slot) {
            return false;
        }
        let properties = self.properties_of(local);
        properties.len() >= MINIMUM_PROPERTIES
            && properties.iter().all(|&property| {
                let t = self.type_of(property);
                let name = syntax::display_name(property);
                self.property_of(slot, &name)
                    .is_some_and(|library| self.has_type(library, t))
            })
    }

    fn shape_declaration_of(&mut self, expression: P<Node>, t: P<Type>) -> Option<P<Node>> {
        let from_symbol = t.symbol().and_then(|symbol| {
            symbol.declarations().iter().copied().find(|declaration| {
                matches!(
                    declaration.kind(),
                    Kind::InterfaceDeclaration | Kind::TypeAliasDeclaration
                )
            })
        });
        from_symbol
            .or_else(|| Self::alias_of(t).and_then(alias_declaration_of))
            .or_else(|| {
                let annotation = self.annotation_at(expression)?;
                let annotated = self.type_from(annotation);
                Self::alias_of(annotated).and_then(alias_declaration_of)
            })
    }

    fn shape_flow_of(&mut self, expression: P<Node>) -> Option<ShapeFlow> {
        let slot = self.external_slot_of(expression)?;
        let slot_type = self.type_at(slot);
        let t = self.type_at(expression);
        if !self.matches_slot(t, slot_type) {
            return None;
        }
        let declaration = self.shape_declaration_of(expression, t)?;
        Some(ShapeFlow {
            declaration,
            target: describe_slot(slot),
        })
    }
}

fn library_matches<'library>(
    reader: &mut Reader<'_>,
    node: P<Node>,
    locals: &[Local],
    library: &'library Library,
) -> Vec<&'library Shape> {
    let names: Vec<&str> = locals.iter().map(|local| local.name.as_ref()).collect();
    let mut named = library.shapes_named(&names, reader.module_format_of(source_file_of(node)));
    if named.is_empty() {
        return named;
    }
    let derived = reader.derived_declarations_of(node);
    if named.iter().any(|shape| shape.is_among(&derived)) {
        return Vec::new();
    }
    named.retain(|shape| reader.matches_shape(locals, shape));
    named.sort_by_key(|shape| shape.property_count());
    named
}

fn copy_message(
    reader: &mut Reader<'_>,
    libraries: &Libraries<'_>,
    site: &ShapeSite,
    properties: &[P<Symbol>],
) -> Option<String> {
    let locals = reader.locals_of(properties);
    if library_matches(reader, site.node, &locals, libraries.outline()).is_empty() {
        return None;
    }
    let library = libraries.complete();
    let matches = library_matches(reader, site.node, &locals, library);
    if matches.is_empty() {
        return None;
    }
    let names: Vec<String> = matches
        .iter()
        .map(|shape| library.describe(shape))
        .collect();
    let exact = matches
        .iter()
        .any(|shape| shape.property_count() == locals.len());
    let advice = if exact {
        "Use the library type instead of copying it."
    } else {
        "Derive it from the library type, for example with Pick, instead of copying its properties."
    };
    Some(format!(
        "This shape copies {}. {advice}",
        list_candidates(&names)
    ))
}

fn flow_targets_in(reader: &mut Reader<'_>, file: &ProjectFile) -> FxHashMap<P<Node>, Vec<String>> {
    let mut targets: FxHashMap<P<Node>, Vec<String>> = FxHashMap::default();
    for &expression in &file.nodes.flow_sources {
        if let Some(flow) = reader.shape_flow_of(expression) {
            let held = targets.entry(flow.declaration).or_default();
            if !held.contains(&flow.target) {
                held.push(flow.target);
            }
        }
    }
    targets
}

fn flow_message(targets: &[String]) -> String {
    format!(
        "This shape copies {}. Derive it from the library type instead of copying its properties.",
        list_candidates(targets)
    )
}

pub fn copies_in(
    project: &mut Project<'_>,
    libraries: &Libraries<'_>,
    file: &ProjectFile,
) -> Vec<CopyProblem> {
    let reader = &mut project.reader;
    let mut sites = Vec::new();
    for &node in &file.nodes.shapes {
        reader.shape_sites_at(node, &mut sites);
    }
    let mut found = Vec::new();
    for site in sites {
        let properties = reader.properties_of(site.t);
        if properties.len() >= MINIMUM_PROPERTIES {
            let message = copy_message(reader, libraries, &site, properties);
            found.push((site.node, message));
        }
    }
    let targets = if found.iter().all(|(_, message)| message.is_some()) {
        FxHashMap::default()
    } else {
        flow_targets_in(reader, file)
    };
    found
        .into_iter()
        .filter_map(|(node, message)| {
            let message =
                message.or_else(|| targets.get(&node).map(|targets| flow_message(targets)))?;
            let problem = project.problem_at(node, Rule::LibraryShape, message);
            Some(copy_of(project, problem, declaration_holding(node)))
        })
        .collect()
}
