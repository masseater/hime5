use super::cache::Shared;
use super::outline::outline_of;
use rustc_hash::{FxHashMap, FxHashSet};
use std::sync::Arc;
use tsrs_ast::{SourceFile, SourceFileParseOptions};
use tsrs_compiler::{CompilerHost, Context, Program, ProgramOptions};
use tsrs_contentmapper as contentmapper;
use tsrs_core::tspath::{self, ComparePathsOptions};
use tsrs_core::{CompilerOptions, P, ScriptKind, Tristate};
use tsrs_module::PackageId;
use tsrs_tsoptions::{
    ExtendedConfigCache, ParseConfigHost, ParsedCommandLine, new_parsed_command_line,
};
use tsrs_vfs::{FS, bundled, cachedvfs, osvfs, wrapvfs};

const SMALLEST_PARALLEL_ROUND: usize = 256;

pub struct Loaded {
    pub program: &'static Program,
    others: FxHashSet<tspath::Path>,
}

impl Loaded {
    pub fn new(program: &'static Program, others: Option<&ProgramOwner>) -> Self {
        let others = others.map_or(&[][..], |owner| owner.program.get_source_files());
        Self {
            program,
            others: others.iter().map(|file| file.path().clone()).collect(),
        }
    }

    pub fn holds(&self, path: &tspath::Path) -> bool {
        self.program.get_source_file_by_path(path).is_some() || self.others.contains(path)
    }
}

struct Host {
    inner: Arc<dyn CompilerHost>,
    shared: Arc<Shared>,
    config: P<ParsedCommandLine>,
    outlined_except: Option<Arc<Loaded>>,
}

impl Host {
    fn is_own_source(&self, opts: &SourceFileParseOptions) -> bool {
        !tspath::is_declaration_file_name(&opts.file_name)
            && self.config.file_names_by_path().contains_key(&opts.path)
    }

    fn takes_outline(&self, opts: &SourceFileParseOptions) -> bool {
        self.outlined_except.as_ref().is_some_and(|loaded| {
            tspath::is_declaration_file_name(&opts.file_name) && !loaded.holds(&opts.path)
        })
    }

    fn outline(&self, opts: &SourceFileParseOptions) -> Option<P<SourceFile>> {
        self.shared.outlines.get(opts, || {
            let outline = outline_of(&self.fs().read_file(&opts.file_name)?)?;
            self.shared.keep_file(outline.len(), || {
                Some(tsrs_parser::parse_source_file_owned(
                    opts.clone(),
                    outline,
                    ScriptKind::TS,
                ))
            })
        })
    }

    fn shared_file(&self, opts: &SourceFileParseOptions) -> Option<P<SourceFile>> {
        self.shared.files.get(opts, || {
            let size = self
                .fs()
                .stat(&opts.file_name)
                .map_or(0, |info| usize::try_from(info.size()).unwrap_or(0));
            self.shared
                .keep_file(size, || self.inner.get_source_file(opts.clone()))
        })
    }
}

impl CompilerHost for Host {
    fn fs(&self) -> &dyn FS {
        self.inner.fs()
    }
    fn default_library_path(&self) -> &str {
        self.inner.default_library_path()
    }
    fn get_current_directory(&self) -> &str {
        self.inner.get_current_directory()
    }
    fn trace(&self, msg: &'static tsrs_diagnostics::Message, args: &[&dyn std::fmt::Display]) {
        self.inner.trace(msg, args);
    }
    fn get_source_file(&self, opts: SourceFileParseOptions) -> Option<P<SourceFile>> {
        if self.is_own_source(&opts) {
            return self.inner.get_source_file(opts);
        }
        if self.takes_outline(&opts)
            && let Some(outline) = self.outline(&opts)
        {
            return Some(outline);
        }
        self.shared_file(&opts)
    }
    fn get_content_mapped_source_files(
        &self,
        parse_options: SourceFileParseOptions,
        mapper: &contentmapper::Mapper,
    ) -> Result<contentmapper::SourceFiles, contentmapper::Error> {
        tsrs_compiler::get_content_mapped_source_files_with(self.fs(), None, parse_options, mapper)
    }
    fn content_mapper_project(&self) -> Option<Arc<dyn contentmapper::Project>> {
        None
    }
    fn get_resolved_project_reference(
        &self,
        file_name: &str,
        path: tspath::Path,
    ) -> Option<P<ParsedCommandLine>> {
        if self
            .config
            .config_file
            .is_some_and(|config_file| config_file.source_file.path() == &path)
        {
            return Some(self.config);
        }
        if let Some(config) = self.shared.references.load(file_name) {
            return config;
        }
        let config = self.shared.keep(0, || {
            self.inner.get_resolved_project_reference(file_name, path)
        });
        self.shared
            .references
            .load_or_store(file_name.into(), config)
            .0
    }
}

pub struct ConfigHost {
    fs: Arc<dyn FS>,
    cwd: String,
    shared: Arc<Shared>,
}

impl ParseConfigHost for ConfigHost {
    fn fs(&self) -> &dyn FS {
        &*self.fs
    }
    fn get_current_directory(&self) -> &str {
        &self.cwd
    }
}

fn file_system() -> Arc<dyn FS> {
    let read_cache = tsrs_core::collections::SyncMap::<String, Option<String>>::default();
    let fs = wrapvfs::wrap(
        osvfs::fs(),
        wrapvfs::Replacements {
            read_file: Some(Box::new(move |path| {
                if !tspath::file_extension_is(path, tspath::EXTENSION_JSON) {
                    return osvfs::fs().read_file(path);
                }
                if let Some(source) = read_cache.load(path) {
                    return source;
                }
                let source = osvfs::fs().read_file(path);
                read_cache.store(path.to_owned(), source.clone());
                source
            })),
            ..Default::default()
        },
    );
    Arc::new(bundled::wrap_fs(cachedvfs::from(Arc::new(fs))))
}

pub struct ProgramOwner {
    pub program: &'static Program,
}

impl Drop for ProgramOwner {
    #[expect(
        unsafe_code,
        reason = "Only this owner holds the program, and nothing it lent outlives the owner."
    )]
    fn drop(&mut self) {
        unsafe {
            tsrs_compiler::free_unshared_program(self.program);
        }
    }
}

fn holds_a_package_twice(program: &'static Program) -> bool {
    let modules = program.get_resolved_modules().values().flatten();
    let types = program.get_resolved_type_reference_directives().values();
    let mut is_seen = FxHashSet::default();
    let mut path_of: FxHashMap<PackageId, &str> = FxHashMap::default();
    modules
        .map(|(_, found)| (found.resolved_file_name, found.package_id))
        .chain(
            types
                .flatten()
                .map(|(_, found)| (found.resolved_file_name, found.package_id)),
        )
        .filter(|(path, id)| !id.name.is_empty() && is_seen.insert(path.as_ptr()))
        .any(|(path, id)| *path_of.entry(id).or_insert(path) != path)
}

impl ConfigHost {
    pub fn new(root: &str) -> Self {
        Self {
            fs: file_system(),
            cwd: root.to_owned(),
            shared: Arc::default(),
        }
    }

    pub fn config_at(&self, path: &str) -> Option<ParsedCommandLine> {
        tsrs_tsoptions::get_parsed_command_line_of_config_file(
            path,
            None,
            None,
            self,
            Some(&*self.shared),
        )
        .0
    }

    pub fn create_program(
        &self,
        options: P<CompilerOptions>,
        roots: Vec<String>,
        directory: &str,
        outlined_except: Option<Arc<Loaded>>,
    ) -> ProgramOwner {
        let config = P::new(new_parsed_command_line(
            P::new(CompilerOptions {
                checkers: Some(1),
                no_emit: Tristate::True,
                ..(*options).clone()
            }),
            roots,
            Vec::new(),
            ComparePathsOptions {
                use_case_sensitive_file_names: self.fs.use_case_sensitive_file_names(),
                current_directory: directory.to_owned(),
            },
        ));
        let shared = &self.shared;
        let package_json_cache = shared.package_json_cache(&self.cwd, &*self.fs);
        let extended_configs: Arc<dyn ExtendedConfigCache + Send> = Arc::<Shared>::clone(shared);
        let compiler_host = tsrs_compiler::new_compiler_host(
            directory,
            Arc::clone(&self.fs),
            &bundled::default_lib_path(),
            Some(extended_configs),
            None,
            None,
        );
        config.file_names_by_path();
        let program_host = Arc::new(Host {
            inner: compiler_host,
            shared: Arc::clone(shared),
            config,
            outlined_except,
        });
        let load = |single_threaded| {
            let mut options = ProgramOptions::new(config, Arc::<Host>::clone(&program_host));
            options.single_threaded = single_threaded;
            options.min_parallel_round_files = SMALLEST_PARALLEL_ROUND;
            options.use_source_of_project_reference = true;
            options.regions = Some(Arc::default());
            options.checker_regions = true;
            let shared = Arc::clone(shared);
            options.create_module_resolver = Some(Arc::new(move |mut resolver_options| {
                resolver_options.package_json_cache = Some(package_json_cache);
                resolver_options.shared_module_resolution_cache =
                    Some(shared.module_resolution_cache(&resolver_options));
                Box::new(tsrs_module::new_resolver(resolver_options))
            }));
            ProgramOwner {
                program: tsrs_compiler::new_program(&Context::default(), options)
                    .expect("a program without cancellation is always created"),
            }
        };
        let loaded = load(Tristate::False);
        if !holds_a_package_twice(loaded.program) {
            return loaded;
        }
        drop(loaded);
        load(Tristate::True)
    }
}
