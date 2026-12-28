use std::num::NonZero;
use std::rc::Rc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use rustc_hash::FxHashSet;
use tsrs_ast::SourceFile;
use tsrs_compiler::{Context, Program};
use tsrs_core::arena::Region;
use tsrs_core::{CompilerOptions, P};
use tsrs_vfs::osvfs;

use crate::analysis::facts_of;
use crate::engine::{self, ConfigHost, Loaded, ProgramOwner, Shared};
use crate::facts::{ProjectFacts, ReportFacts};
use crate::inputs::{Dependency, Inputs, Package, Packages};
use crate::library::{Detail, Libraries, Library};
use crate::nodes::nodes_in;
use crate::owners::Scan;
use crate::paths;
use crate::project::{Project, ProjectFile};
use crate::reader::Reader;
use crate::strings;
use crate::syntax;

const NO_CHECK_PRAGMA: &str = "@ts-nocheck";
const FIRST_CHUNK: usize = 1 << 20;
const STACK_SIZE: usize = 512 << 20;

struct Config {
    path: String,
    options: P<CompilerOptions>,
    file_names: Vec<String>,
}

pub struct Workspace {
    root: String,
    configs: Vec<String>,
    generated: FxHashSet<String>,
    host: ConfigHost,
    inputs: &'static dyn Inputs,
}

fn skips_type_checking(file: P<SourceFile>) -> bool {
    let text = file.text();
    tsrs_scanner::get_leading_comment_ranges(text, 0).any(|range| {
        let comment = &text[syntax::index_of(range.pos())..syntax::index_of(range.end())];
        comment
            .strip_prefix("//")
            .is_some_and(|line| strings::trim_start(line).starts_with(NO_CHECK_PRAGMA))
    })
}

impl Workspace {
    pub fn new(
        root: &str,
        configs: Vec<String>,
        generated: FxHashSet<String>,
        inputs: &'static dyn Inputs,
    ) -> Self {
        tsrs_compiler::enable_lazy_dts();
        Self {
            root: root.to_owned(),
            configs,
            generated,
            host: ConfigHost {
                fs: engine::file_system(),
                cwd: root.to_owned(),
                shared: Arc::new(Shared::new(inputs)),
            },
            inputs,
        }
    }

    fn packages(&self) -> Packages {
        let mut found = self.inputs.packages(&self.root, &self.configs);
        if cfg!(windows) {
            let packages = found.packages.iter_mut();
            for dependency in packages.flat_map(|package| &mut package.dependencies) {
                dependency.declarations = osvfs::fs().realpath(&dependency.declarations);
            }
        }
        found
    }

    fn config_at(&self, path: &str) -> Option<Config> {
        let (parsed, _) = tsrs_tsoptions::get_parsed_command_line_of_config_file(
            path,
            None,
            None,
            &self.host,
            Some(&*self.host.shared),
        );
        let parsed = parsed.filter(|parsed| !parsed.file_names().is_empty())?;
        Some(Config {
            path: path.to_owned(),
            options: parsed.compiler_options()?,
            file_names: parsed.file_names().to_vec(),
        })
    }

    fn files_of(&self, program: &'static Program, config: &Config) -> Vec<ProjectFile> {
        let names: FxHashSet<&str> = config
            .file_names
            .iter()
            .filter(|&name| !self.generated.contains(name))
            .map(String::as_str)
            .collect();
        program
            .get_source_files()
            .iter()
            .copied()
            .filter(|file| {
                names.contains(file.file_name())
                    && !file.is_declaration_file()
                    && !skips_type_checking(*file)
            })
            .map(|source| ProjectFile {
                source,
                nodes: nodes_in(source),
                is_test: syntax::is_test_path(source.file_name()),
            })
            .collect()
    }

    fn program_of(
        &self,
        config: &Config,
        roots: Vec<String>,
        loaded: Option<Arc<Loaded>>,
    ) -> ProgramOwner {
        let directory = paths::parent(&config.path);
        engine::create_program(config.options, roots, directory, &self.host, loaded)
    }

    fn loaded_for(
        &self,
        config: &Config,
        dependencies: &[Dependency],
        main: &'static Program,
        files: &[ProjectFile],
    ) -> Loaded {
        let imported: FxHashSet<&str> = files
            .iter()
            .flat_map(|file| syntax::imports_of(file.source))
            .collect();
        let missing: Vec<String> = dependencies
            .iter()
            .filter(|dependency| {
                imported.contains(dependency.specifier.as_str())
                    && main.get_source_file(&dependency.declarations).is_none()
            })
            .map(|dependency| dependency.declarations.clone())
            .collect();
        let others = (!missing.is_empty()).then(|| self.program_of(config, missing, None));
        Loaded::new(main, others.as_ref())
    }

    fn library_of(
        &self,
        config: &Config,
        dependencies: &[Dependency],
        main: &'static Program,
        loaded: Option<Arc<Loaded>>,
    ) -> Library {
        let mut seen = FxHashSet::default();
        let roots = dependencies
            .iter()
            .map(|dependency| &dependency.declarations)
            .filter(|&declarations| seen.insert(declarations))
            .cloned()
            .collect();
        let owner = self.program_of(config, roots, loaded.clone());
        Library::new(owner, main, loaded, dependencies)
    }

    fn has_owners(project: &mut Project<'_>, config: &Config, dependencies: &[Dependency]) -> bool {
        config.file_names.iter().any(|name| {
            project
                .reader
                .program
                .get_source_file(name)
                .is_some_and(|file| project.reader.marks_of(file).owner)
        }) || dependencies
            .iter()
            .any(|dependency| dependency.mentions_owner)
    }

    fn with_project<Found>(
        &self,
        config: &Config,
        package: &Package,
        read: impl FnOnce(Project<'_>, Scan) -> Found,
    ) -> Found {
        let dependencies = &package.dependencies;
        let mut roots = config.file_names.clone();
        roots.extend(
            dependencies
                .iter()
                .filter(|dependency| dependency.is_marked)
                .map(|dependency| dependency.declarations.clone()),
        );
        let owner = self.program_of(config, roots, None);
        let program = owner.program;
        program.bind_source_files();
        let mut checker = program.get_type_checker(&Context::default());
        let reader = Reader::new(&mut checker, program);
        let files = self.files_of(program, config);
        let name = package.name.as_deref().map(Arc::from);
        let mut project = Project::new(reader, &self.root, name, &package.directory, files);
        let scan = if Self::has_owners(&mut project, config, dependencies) {
            project.scan_owners()
        } else {
            Scan::default()
        };
        read(project, scan)
    }

    fn facts_at(&self, config: &Config, package: &Package) -> ProjectFacts {
        let dependencies = &package.dependencies;
        self.with_project(config, package, |mut project, scan| {
            let program = project.reader.program;
            let files = Rc::clone(&project.files);
            let libraries = Libraries::new(|detail| {
                let loaded = (detail == Detail::Outline)
                    .then(|| Arc::new(self.loaded_for(config, dependencies, program, &files)));
                self.library_of(config, dependencies, program, loaded)
            });
            facts_of(&mut project, scan, &libraries)
        })
    }

    fn each_project<Found: Default + Send + Sync>(
        &self,
        read: impl Fn(&Config, &Package) -> Found + Sync,
    ) -> Vec<Found> {
        let region = Region::new_scratch(FIRST_CHUNK);
        let (parsed, found) = std::thread::scope(|scope| {
            let found = scope.spawn(|| self.packages());
            let parsed: Vec<Option<Config>> = tsrs_compiler::worker_pool().install(|| {
                let _scope = region.enter();
                self.configs
                    .iter()
                    .map(|path| self.config_at(path))
                    .collect()
            });
            (parsed, found.join().expect("the packages are read"))
        });
        let mut order: Vec<usize> = (0..parsed.len()).collect();
        order.sort_by_key(|&at| {
            std::cmp::Reverse(
                parsed[at]
                    .as_ref()
                    .map_or(0, |config| config.file_names.len()),
            )
        });
        let results: Vec<OnceLock<Found>> = parsed.iter().map(|_| OnceLock::new()).collect();
        let next = AtomicUsize::new(0);
        let workers = std::thread::available_parallelism().map_or(1, NonZero::get);
        let kept = Mutex::new(Vec::new());
        std::thread::scope(|scope| {
            for _ in 0..workers.min(parsed.len()) {
                let work = || {
                    let scratch = Region::new_scratch(FIRST_CHUNK);
                    let entered = scratch.enter();
                    while let Some(&at) = order.get(next.fetch_add(1, Ordering::Relaxed)) {
                        let package = &found.packages[found.configs[at]];
                        let facts = parsed[at]
                            .as_ref()
                            .map_or_default(|config| read(config, package));
                        let _ = results[at].set(facts);
                    }
                    drop(entered);
                    kept.lock()
                        .unwrap_or_else(PoisonError::into_inner)
                        .push(scratch);
                };
                std::thread::Builder::new()
                    .stack_size(STACK_SIZE)
                    .spawn_scoped(scope, work)
                    .expect("the system starts a thread for each worker");
            }
        });
        results
            .into_iter()
            .map(|found| found.into_inner().unwrap_or_default())
            .collect()
    }

    pub fn facts(&self) -> Vec<ProjectFacts> {
        self.each_project(|config, package| self.facts_at(config, package))
    }

    pub fn report_facts(&self) -> Vec<ReportFacts> {
        self.each_project(|config, package| {
            self.with_project(config, package, |mut project, scan| {
                project.report_facts(scan)
            })
        })
    }
}
