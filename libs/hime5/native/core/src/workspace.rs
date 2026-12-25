use std::num::NonZero;
use std::rc::Rc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use rustc_hash::FxHashSet;
use tsrs_ast::SourceFile;
use tsrs_compiler::{Context, Program};
use tsrs_core::arena::Region;
use tsrs_core::{CompilerOptions, P};

use crate::analysis::facts_of;
use crate::engine::{self, ConfigHost, Loaded, ProgramOwner};
use crate::facts::{ProjectFacts, ReportFacts};
use crate::library::{Detail, Libraries, Library};
use crate::nodes::nodes_in;
use crate::owners::Scan;
use crate::packages::{Dependency, Packages};
use crate::paths;
use crate::project::{Project, ProjectFile};
use crate::reader::Reader;
use crate::strings;
use crate::syntax;

const CONFIG_FILE: &str = "tsconfig.json";
const NO_CHECK_PRAGMA: &str = "@ts-nocheck";
const SKIPPED_DIRECTORIES: [&str; 3] = ["node_modules", "dist", "coverage"];
const FIRST_CHUNK: usize = 1 << 20;
const STACK_SIZE: usize = 512 << 20;

struct Config {
    path: String,
    options: P<CompilerOptions>,
    file_names: Vec<String>,
}

pub struct Workspace {
    root: String,
    pub configs: Vec<String>,
    generated: FxHashSet<String>,
    host: ConfigHost,
    packages: Packages,
}

fn is_visible(path: &str) -> bool {
    path.split('/')
        .all(|segment| !segment.starts_with('.') && !SKIPPED_DIRECTORIES.contains(&segment))
}

fn config_files_in(root: &str, listed: &[String]) -> Vec<String> {
    let mut configs: Vec<String> = listed
        .iter()
        .filter(|path| paths::base_name(path) == CONFIG_FILE && is_visible(path))
        .map(|path| format!("{root}/{path}"))
        .collect();
    configs.sort_by(|left, right| strings::compare(left, right));
    configs.dedup();
    configs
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
    pub fn new(root: &str, listed: &[String], generated: FxHashSet<String>) -> Self {
        tsrs_compiler::enable_lazy_dts();
        Self {
            root: root.to_owned(),
            configs: config_files_in(root, listed),
            generated,
            host: ConfigHost {
                fs: engine::file_system(),
                cwd: root.to_owned(),
                shared: Arc::default(),
            },
            packages: Packages::default(),
        }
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
                imported.contains(dependency.specifier.as_ref())
                    && main.get_source_file(&dependency.declarations).is_none()
            })
            .map(|dependency| dependency.declarations.to_string())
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
            .map(ToString::to_string)
            .collect();
        let owner = self.program_of(config, roots, loaded.clone());
        Library::new(owner, main, loaded, dependencies)
    }

    fn has_owners(
        &self,
        project: &mut Project<'_>,
        config: &Config,
        dependencies: &[Dependency],
    ) -> bool {
        config.file_names.iter().any(|name| {
            project
                .reader
                .program
                .get_source_file(name)
                .is_some_and(|file| project.reader.marks_of(file).owner)
        }) || dependencies
            .iter()
            .any(|dependency| self.packages.mentions_owner(dependency))
    }

    fn with_project<Found>(
        &self,
        config: &Config,
        read: impl FnOnce(&mut Project<'_>, Scan, &[Dependency]) -> Found,
    ) -> Found {
        let directory = Packages::directory_above(paths::parent(&config.path), &self.root);
        let name = self
            .packages
            .manifest(&directory)
            .and_then(|manifest| manifest.name.as_deref().map(Arc::from));
        let dependencies = self.packages.dependencies_of(&directory);
        let mut roots = config.file_names.clone();
        roots.extend(
            dependencies
                .iter()
                .filter(|dependency| self.packages.is_marked(dependency))
                .map(|dependency| dependency.declarations.to_string()),
        );
        let owner = self.program_of(config, roots, None);
        let program = owner.program;
        program.bind_source_files();
        let mut checker = program.get_type_checker(&Context::default());
        let reader = Reader::new(&mut checker, program);
        let files = self.files_of(program, config);
        let mut project = Project::new(reader, &self.root, name, &directory, files);
        let scan = if self.has_owners(&mut project, config, &dependencies) {
            project.scan_owners()
        } else {
            Scan::default()
        };
        read(&mut project, scan, &dependencies)
    }

    fn facts_at(&self, config: &Config) -> ProjectFacts {
        self.with_project(config, |project, scan, dependencies| {
            let program = project.reader.program;
            let files = Rc::clone(&project.files);
            let libraries = Libraries::new(|detail| {
                let loaded = (detail == Detail::Outline)
                    .then(|| Arc::new(self.loaded_for(config, dependencies, program, &files)));
                self.library_of(config, dependencies, program, loaded)
            });
            facts_of(project, scan, &libraries)
        })
    }

    fn each_project<Found: Default + Send + Sync>(
        &self,
        read: impl Fn(&Config) -> Found + Sync,
    ) -> Vec<Found> {
        let region = Region::new_scratch(FIRST_CHUNK);
        let parsed: Vec<Option<Config>> = tsrs_compiler::worker_pool().install(|| {
            let _scope = region.enter();
            self.configs
                .iter()
                .map(|path| self.config_at(path))
                .collect()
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
                        let found = parsed[at].as_ref().map_or_default(&read);
                        let _ = results[at].set(found);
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
        self.each_project(|config| self.facts_at(config))
    }

    pub fn report_facts(&self) -> Vec<ReportFacts> {
        self.each_project(|config| {
            self.with_project(config, |project, scan, _| project.report_facts(scan))
        })
    }
}
