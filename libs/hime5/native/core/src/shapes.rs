use rustc_hash::FxHashMap;
use tsrs_ast::{Kind, Node, Symbol};
use tsrs_checker::Type;
use tsrs_core::P;

use crate::analysis::Analysis;
use crate::facts::Problem;
use crate::flows::{alias_declaration_of, describe_slot};
use crate::library::{Form, Library, Shape};
use crate::outcomes::CANDIDATE_LIMIT;
use crate::project::ProjectFile;
use crate::reader::Reader;
use crate::syntax::{self, source_file_of};

const SHAPE_RULE: &str = "library-shape";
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

fn shown(targets: &[String]) -> String {
    targets[..targets.len().min(CANDIDATE_LIMIT)].join(", ")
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

    fn same_property(&mut self, local: P<Type>, library: P<Symbol>) -> bool {
        let t = self.type_of(library);
        t != self.checker.get_any_type()
            && t != self.checker.get_unknown_type()
            && self.checker.is_type_assignable_to_exported(local, t)
            && self.checker.is_type_assignable_to_exported(t, local)
    }

    fn library_type_of(&mut self, shape: &Shape) -> Option<P<Type>> {
        let declaration = shape.declaration;
        let symbol = self.raw_symbol_at(declaration.name()?)?;
        match shape.form {
            Form::Declared => Some(self.declared_type(symbol)),
            Form::Schema => {
                let t = self.type_of_symbol_at(symbol, declaration)?;
                self.schema_type_of(t)
            }
        }
    }

    fn matches_shape(&mut self, locals: &[Local], shape: &Shape) -> bool {
        let Some(t) = self.library_type_of(shape) else {
            return false;
        };
        let package = syntax::package_of(source_file_of(shape.declaration).get().file_name());
        locals.iter().all(|local| {
            self.property_of(t, &local.name).is_some_and(|library| {
                library.declarations().iter().any(|&declaration| {
                    syntax::package_of(source_file_of(declaration).file_name()) == package
                }) && self.same_property(local.t, library)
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
                    .is_some_and(|library| self.same_property(t, library))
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

impl Analysis<'_, '_, '_> {
    fn library_matches<'library>(
        &mut self,
        node: P<Node>,
        locals: &[Local],
        library: &'library Library,
    ) -> Vec<&'library Shape> {
        let names: Vec<&str> = locals.iter().map(|local| local.name.as_ref()).collect();
        let mut named = library.shapes_named(&names);
        if named.is_empty() {
            return named;
        }
        let reader = &mut self.project.reader;
        let derived = reader.derived_declarations_of(node);
        if named
            .iter()
            .any(|shape| derived.contains(&shape.declaration))
        {
            return Vec::new();
        }
        named.retain(|shape| reader.matches_shape(locals, shape));
        named.sort_by_key(|shape| shape.property_count());
        named
    }

    fn shape_problem_of(&mut self, site: &ShapeSite, properties: &[P<Symbol>]) -> Option<Problem> {
        let locals = self.project.reader.locals_of(properties);
        if self
            .library_matches(site.node, &locals, self.libraries.outline())
            .is_empty()
        {
            return None;
        }
        let library = self.libraries.complete();
        let matches = self.library_matches(site.node, &locals, library);
        if matches.is_empty() {
            return None;
        }
        let names: Vec<String> = matches
            .iter()
            .take(CANDIDATE_LIMIT)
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
        let message = format!("This shape copies {}. {advice}", shown(&names));
        Some(self.project.problem_at(site.node, SHAPE_RULE, message))
    }

    fn flow_problem_of(
        &mut self,
        node: P<Node>,
        targets: &FxHashMap<P<Node>, Vec<String>>,
    ) -> Option<Problem> {
        let found = targets.get(&node)?;
        let message = format!(
            "This shape copies {}. Derive it from the library type instead of copying its properties.",
            shown(found)
        );
        Some(self.project.problem_at(node, SHAPE_RULE, message))
    }

    fn flow_targets_in(&mut self, file: &ProjectFile) -> FxHashMap<P<Node>, Vec<String>> {
        let mut targets: FxHashMap<P<Node>, Vec<String>> = FxHashMap::default();
        for &expression in &file.nodes.flow_sources {
            if let Some(flow) = self.project.reader.shape_flow_of(expression) {
                let held = targets.entry(flow.declaration).or_default();
                if !held.contains(&flow.target) {
                    held.push(flow.target);
                }
            }
        }
        targets
    }

    pub fn shape_problems_in(&mut self, file: &ProjectFile) -> Vec<Problem> {
        let mut sites = Vec::new();
        for &node in &file.nodes.shapes {
            self.project.reader.shape_sites_at(node, &mut sites);
        }
        let mut found = Vec::new();
        for site in sites {
            let properties = self.project.reader.properties_of(site.t);
            if properties.len() >= MINIMUM_PROPERTIES {
                let problem = self.shape_problem_of(&site, properties);
                found.push((site.node, problem));
            }
        }
        if found.iter().all(|(_, problem)| problem.is_some()) {
            return found
                .into_iter()
                .filter_map(|(_, problem)| problem)
                .collect();
        }
        let targets = self.flow_targets_in(file);
        found
            .into_iter()
            .filter_map(|(node, problem)| problem.or_else(|| self.flow_problem_of(node, &targets)))
            .collect()
    }
}
