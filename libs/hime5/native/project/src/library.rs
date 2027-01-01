use std::borrow::Cow;
use std::cell::{LazyCell, OnceCell};
use std::hash::{Hash, Hasher};
use std::rc::Rc;
use std::sync::Arc;

use hime5_installed::{Dependency, ModuleFormat};
use rustc_hash::{FxHashMap, FxHashSet, FxHasher};
use tsrs_ast::{Kind, Node, SourceFile, Symbol};
use tsrs_checker::Type;
use tsrs_compiler::{Context, Program};
use tsrs_core::P;

use crate::engine::{Loaded, ProgramOwner};
use crate::reader::{Reader, Values, vocabulary_of};
use crate::syntax::{self, source_file_of};

const NAMESPACE_DEPTH: usize = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Form {
    Declared,
    Schema,
}

struct Export {
    symbol: P<Symbol>,
    qualifier: Rc<str>,
    name: Cow<'static, str>,
    declared: Option<P<Node>>,
    variable: Option<P<Node>>,
}

impl Export {
    fn type_name(&self, form: Form) -> String {
        let Self {
            qualifier, name, ..
        } = self;
        match form {
            Form::Declared => format!("{qualifier}{name}"),
            Form::Schema => format!("(typeof {qualifier}{name})[\"Type\"]"),
        }
    }

    fn forms(&self) -> impl Iterator<Item = (Form, P<Node>)> {
        let declared = self.declared.map(|node| (Form::Declared, node));
        declared
            .into_iter()
            .chain(self.variable.map(|node| (Form::Schema, node)))
    }
}

pub struct NamedValues {
    pub type_name: String,
    pub values: Values,
    declaration: Option<P<Node>>,
}

impl NamedValues {
    pub fn is_among(&self, declarations: &FxHashSet<P<Node>>) -> bool {
        self.declaration
            .is_some_and(|declaration| declarations.contains(&declaration))
    }
}

pub struct Entry {
    pub specifier: Arc<str>,
    format: Option<ModuleFormat>,
    exports: Vec<Export>,
    named_values: OnceCell<Vec<NamedValues>>,
}

impl Entry {
    pub fn serves(&self, format: ModuleFormat) -> bool {
        self.format.is_none_or(|served| served == format)
    }
}

type HeldShape = Option<(P<Node>, Rc<PropertyNames>)>;

struct PropertyNames {
    names: Vec<Cow<'static, str>>,
    mask: u64,
}

pub struct Shape {
    form: Form,
    declaration: P<Node>,
    entry: usize,
    export: usize,
    properties: Rc<PropertyNames>,
}

impl Shape {
    pub fn property_count(&self) -> usize {
        self.properties.names.len()
    }

    pub fn is_among(&self, declarations: &FxHashSet<P<Node>>) -> bool {
        declarations.contains(&self.declaration)
    }

    pub fn package(&self) -> &str {
        syntax::package_of(source_file_of(self.declaration))
    }

    pub fn type_in(&self, reader: &mut Reader<'_>) -> Option<P<Type>> {
        let symbol = reader.raw_symbol_at(self.declaration.name()?)?;
        type_of(reader, symbol, self.form, self.declaration)
    }

    fn holds(&self, names: &[&str], mask: u64) -> bool {
        self.properties.mask & mask == mask
            && names
                .iter()
                .all(|&name| self.properties.names.iter().any(|held| held == name))
    }
}

pub struct Library {
    owner: ProgramOwner,
    main: &'static Program,
    outlined_except: Option<Arc<Loaded>>,
    entries: Vec<Entry>,
    shapes: OnceCell<Vec<Shape>>,
}

fn mask_of<'name>(names: impl Iterator<Item = &'name str>) -> u64 {
    names.fold(0, |mask, name| {
        let mut hasher = FxHasher::default();
        name.hash(&mut hasher);
        mask | 1 << (hasher.finish() >> (u64::BITS - 6))
    })
}

fn exports_of(reader: &mut Reader<'_>, file: P<SourceFile>) -> Vec<Export> {
    let Some(module) = reader.raw_symbol_at(file.as_node()) else {
        return Vec::new();
    };
    let assigned = module
        .exports()
        .and_then(|exports| exports.lookup(tsrs_ast::INTERNAL_SYMBOL_NAME_EXPORT_EQUALS));
    let roots = match assigned {
        Some(assigned) => vec![reader.resolved(assigned)],
        None => reader.exports_of(module),
    };
    let mut found = Vec::new();
    let qualifier = Rc::from("");
    for exported in roots {
        visit(reader, exported, &qualifier, &mut Vec::new(), &mut found);
    }
    found
}

fn visit(
    reader: &mut Reader<'_>,
    exported: P<Symbol>,
    qualifier: &Rc<str>,
    ancestors: &mut Vec<P<Symbol>>,
    found: &mut Vec<Export>,
) {
    let symbol = reader.resolved(exported);
    let declarations = symbol.declarations();
    let of =
        |accepts: fn(P<Node>) -> bool| declarations.iter().copied().find(|&node| accepts(node));
    let export = Export {
        symbol,
        qualifier: Rc::clone(qualifier),
        name: syntax::display_name(exported),
        declared: of(syntax::is_type_declaration).filter(|&node| !syntax::is_generic(node)),
        variable: of(|node| node.kind() == Kind::VariableDeclaration),
    };
    let is_namespace = of(|node| node.kind() == Kind::ModuleDeclaration).is_some();
    let is_entered =
        is_namespace && ancestors.len() < NAMESPACE_DEPTH && !ancestors.contains(&symbol);
    let nested = is_entered.then(|| Rc::from(format!("{qualifier}{}.", export.name)));
    if export.variable.is_some() || syntax::declares_a_type(declarations) {
        found.push(export);
    }
    let Some(qualifier) = nested else {
        return;
    };
    ancestors.push(symbol);
    for member in reader.exports_of(symbol) {
        visit(reader, member, &qualifier, ancestors, found);
    }
    ancestors.pop();
}

fn type_of(
    reader: &mut Reader<'_>,
    symbol: P<Symbol>,
    form: Form,
    declaration: P<Node>,
) -> Option<P<Type>> {
    match form {
        Form::Declared => Some(reader.declared_type(symbol)),
        Form::Schema => {
            let t = reader.type_of_symbol_at(symbol, declaration)?;
            reader.schema_type_of(t)
        }
    }
}

fn is_indexed_declaration(node: P<Node>) -> bool {
    syntax::is_type_declaration(node) || node.kind() == Kind::VariableDeclaration
}

fn offset_of(node: P<Node>) -> u32 {
    node.pos().expect_source("a parsed node has a start")
}

fn same_place(root: P<Node>, declaration: P<Node>) -> Option<P<Node>> {
    let place = offset_of(declaration);
    let mut found = None;
    root.for_each_child_static(&mut |child| {
        let start = offset_of(child);
        if start > place || syntax::end_of(child) < place {
            return false;
        }
        found = if start == place
            && child.kind() == declaration.kind()
            && is_indexed_declaration(child)
        {
            Some(child)
        } else {
            same_place(child, declaration)
        };
        found.is_some()
    });
    found
}

fn counterpart_in(program: &Program, declaration: P<Node>) -> Option<P<Node>> {
    let file = source_file_of(declaration);
    let held = program.get_source_file_by_path(file.path())?;
    if held == file {
        Some(declaration)
    } else {
        same_place(held.as_node(), declaration)
    }
}

pub fn declarations_in<'dependency>(
    dependency: &'dependency Dependency,
    main: &Program,
) -> Vec<(Option<ModuleFormat>, &'dependency str)> {
    dependency.loaded(|path| main.get_source_file(path).is_some())
}

impl Library {
    pub fn new(
        owner: ProgramOwner,
        main: &'static Program,
        outlined_except: Option<Arc<Loaded>>,
        dependencies: &[Dependency],
    ) -> Self {
        let program = owner.program;
        program.bind_source_files();
        let mut checker = program.get_type_checker(&Context::default());
        let mut reader = Reader::new(&mut checker, program);
        let entries = dependencies
            .iter()
            .flat_map(|dependency| {
                let declarations = declarations_in(dependency, main).into_iter();
                declarations.map(move |(format, path)| (dependency, format, path))
            })
            .filter_map(|(dependency, format, path)| {
                let file = program.get_source_file(path)?;
                Some(Entry {
                    specifier: dependency.specifier.as_str().into(),
                    format,
                    exports: exports_of(&mut reader, file),
                    named_values: OnceCell::new(),
                })
            })
            .collect();
        drop(checker);
        Self {
            owner,
            main,
            outlined_except,
            entries,
            shapes: OnceCell::new(),
        }
    }

    fn read<Found>(&self, run: impl FnOnce(&mut Reader<'_>) -> Found) -> Found {
        let program = self.owner.program;
        let mut checker = program.get_type_checker(&Context::default());
        run(&mut Reader::new(&mut checker, program))
    }

    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }

    pub fn is_partial(&self, entry: &Entry) -> bool {
        self.outlined_except.as_ref().is_some_and(|loaded| {
            entry
                .exports
                .iter()
                .flat_map(Export::forms)
                .any(|(_, declaration)| {
                    matches!(
                        declaration.kind(),
                        Kind::TypeAliasDeclaration | Kind::VariableDeclaration
                    ) && !loaded.holds(source_file_of(declaration).path())
                })
        })
    }

    pub fn named_values_of<'entry>(&self, entry: &'entry Entry) -> &'entry [NamedValues] {
        entry.named_values.get_or_init(|| {
            self.read(|reader| {
                let mut found = Vec::new();
                for export in &entry.exports {
                    for (form, declaration) in export.forms() {
                        let vocabulary = type_of(reader, export.symbol, form, declaration)
                            .and_then(vocabulary_of);
                        if let Some(vocabulary) = vocabulary {
                            let type_name = export.type_name(form);
                            found.push(NamedValues {
                                type_name,
                                values: vocabulary.values,
                                declaration: counterpart_in(self.main, declaration),
                            });
                        }
                    }
                }
                found
            })
        })
    }

    pub fn type_names(&self) -> impl Iterator<Item = &str> {
        self.entries
            .iter()
            .flat_map(|entry| &entry.exports)
            .filter(|export| syntax::declares_a_type(export.symbol.declarations()))
            .map(|export| export.name.as_ref())
    }

    pub fn self_named_types(&self) -> impl Iterator<Item = &str> {
        self.entries
            .iter()
            .flat_map(|entry| &entry.exports)
            .filter(|export| {
                let declarations = export.symbol.declarations();
                syntax::declares_a_type(declarations)
                    && syntax::spells_its_name(declarations, &export.name)
            })
            .map(|export| export.name.as_ref())
    }

    fn shapes(&self) -> &[Shape] {
        self.shapes
            .get_or_init(|| self.read(|reader| self.shapes_within(reader)))
    }

    fn shapes_within(&self, reader: &mut Reader<'_>) -> Vec<Shape> {
        let mut known: FxHashMap<(P<Symbol>, Form), HeldShape> = FxHashMap::default();
        let mut found = Vec::new();
        for (at, entry) in self.entries.iter().enumerate() {
            for (index, export) in entry.exports.iter().enumerate() {
                for (form, declaration) in export.forms() {
                    let shape = known.entry((export.symbol, form)).or_insert_with(|| {
                        let t = type_of(reader, export.symbol, form, declaration)?;
                        let declaration = counterpart_in(self.main, declaration)?;
                        if !reader.is_object_type(t) {
                            return None;
                        }
                        let names = reader.property_names_of(t);
                        let mask = mask_of(names.iter().map(AsRef::as_ref));
                        Some((declaration, Rc::new(PropertyNames { names, mask })))
                    });
                    if let Some((declaration, properties)) = shape {
                        found.push(Shape {
                            form,
                            declaration: *declaration,
                            entry: at,
                            export: index,
                            properties: Rc::clone(properties),
                        });
                    }
                }
            }
        }
        found
    }

    pub fn shapes_named(&self, names: &[&str], format: ModuleFormat) -> Vec<&Shape> {
        let mask = mask_of(names.iter().copied());
        self.shapes()
            .iter()
            .filter(|shape| self.entries[shape.entry].serves(format) && shape.holds(names, mask))
            .collect()
    }

    pub fn describe(&self, shape: &Shape) -> String {
        let entry = &self.entries[shape.entry];
        format!(
            "{} from {}",
            entry.exports[shape.export].type_name(shape.form),
            entry.specifier
        )
    }
}

type Loading<'load> = LazyCell<Library, Box<dyn FnOnce() -> Library + 'load>>;

pub struct Libraries<'load> {
    outline: Loading<'load>,
    complete: Loading<'load>,
}

impl<'load> Libraries<'load> {
    pub fn new(
        outline: impl FnOnce() -> Library + 'load,
        complete: impl FnOnce() -> Library + 'load,
    ) -> Self {
        Self {
            outline: LazyCell::new(Box::new(outline)),
            complete: LazyCell::new(Box::new(complete)),
        }
    }

    pub fn outline(&self) -> &Library {
        &self.outline
    }

    pub fn complete(&self) -> &Library {
        &self.complete
    }
}
