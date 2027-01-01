use std::num::NonZero;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use hime5_facts::{ProjectFacts, ReportFacts, SharedConstants, compare, paths};
use hime5_installed::{Dependency, Packages};
use rustc_hash::FxHashSet;
use tsrs_ast::SourceFile;
use tsrs_compiler::{Context, Program};
use tsrs_core::arena::Region;
use tsrs_core::{CompilerOptions, P};

use crate::checks::facts_of;
use crate::concepts::{Project, ProjectFile, Scan, scan_owners};
use crate::engine::{self, ConfigHost, Loaded, ProgramOwner};
use crate::library::{Detail, Libraries, Library};
use crate::reader::Reader;
use crate::report_facts::report_facts_of;
use crate::syntax::{self, nodes_in};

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
    configs: Vec<String>,
    judged: FxHashSet<String>,
    host: ConfigHost,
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
    configs.sort_by(|left, right| compare(left, right));
    configs.dedup();
    configs
}

fn skips_type_checking(file: P<SourceFile>) -> bool {
    let text = file.text();
    tsrs_scanner::get_leading_comment_ranges(text, 0).any(|range| {
        let comment = &text[syntax::index_of(range.pos())..syntax::index_of(range.end())];
        comment
            .strip_prefix("//")
            .is_some_and(|line| syntax::trim_start(line).starts_with(NO_CHECK_PRAGMA))
    })
}

pub fn free_later(held: impl Send + 'static) {
    tsrs_compiler::worker_pool().spawn(move || drop(held));
}

impl Workspace {
    #[must_use]
    pub fn new(root: &str, listed: &[String], generated: &FxHashSet<String>) -> Self {
        tsrs_compiler::enable_lazy_dts();
        Self {
            root: root.to_owned(),
            configs: config_files_in(root, listed),
            judged: listed
                .iter()
                .filter(|&path| !generated.contains(path))
                .map(|path| format!("{root}/{path}"))
                .collect(),
            host: ConfigHost {
                fs: engine::file_system(),
                cwd: root.to_owned(),
                shared: Arc::default(),
            },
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
            .filter(|&name| self.judged.contains(name))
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
                is_test: paths::is_test_path(source.file_name()),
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
            .filter(|dependency| imported.contains(dependency.specifier.as_str()))
            .map(|dependency| dependency.resolved(|path| main.get_source_file(path).is_some()))
            .filter(|declarations| main.get_source_file(declarations).is_none())
            .map(str::to_owned)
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
            .map(|dependency| dependency.resolved(|path| main.get_source_file(path).is_some()))
            .filter(|&declarations| seen.insert(declarations))
            .map(str::to_owned)
            .collect();
        let owner = self.program_of(config, roots, loaded.clone());
        Library::new(owner, main, loaded, dependencies)
    }

    fn with_project<Found>(
        &self,
        config: &Config,
        dependencies: &[Dependency],
        read: impl FnOnce(Project<'_>, &[ProjectFile], Scan, &'static Program) -> Found,
    ) -> Found {
        let mut roots = config.file_names.clone();
        roots.extend(
            dependencies
                .iter()
                .filter(|dependency| dependency.is_marked)
                .map(|dependency| dependency.root().to_owned()),
        );
        let owner = self.program_of(config, roots, None);
        let program = owner.program;
        program.bind_source_files();
        let mut checker = program.get_type_checker(&Context::default());
        let reader = Reader::new(&mut checker, program);
        let files = self.files_of(program, config);
        let entries: Vec<P<SourceFile>> = dependencies
            .iter()
            .filter(|dependency| dependency.is_marked)
            .filter_map(|dependency| program.get_source_file(dependency.root()))
            .collect();
        let mut project = Project::new(reader, &self.root, &files, &entries);
        let scan = scan_owners(&mut project, &files);
        read(project, &files, scan, program)
    }

    fn facts_at(
        &self,
        config: &Config,
        dependencies: &[Dependency],
        shared: &SharedConstants,
    ) -> ProjectFacts {
        self.with_project(config, dependencies, |mut project, files, scan, program| {
            let libraries = Libraries::new(|detail| {
                let loaded = (detail == Detail::Outline)
                    .then(|| Arc::new(self.loaded_for(config, dependencies, program, files)));
                self.library_of(config, dependencies, program, loaded)
            });
            facts_of(&mut project, files, scan, &libraries, shared)
        })
    }

    fn each_project<Found: Send + Sync>(
        &self,
        read: impl Fn(&Config, &[Dependency]) -> Found + Sync,
    ) -> Vec<Found> {
        let region = Region::new_scratch(FIRST_CHUNK);
        let (parsed, packages) = tsrs_compiler::worker_pool().install(|| {
            let parsed: Vec<Config> = {
                let _scope = region.enter();
                let configs = self.configs.iter();
                configs.filter_map(|path| self.config_at(path)).collect()
            };
            let used: Vec<&str> = parsed.iter().map(|config| config.path.as_str()).collect();
            let packages = Packages::on_disk(&self.root, &used);
            (parsed, packages)
        });
        let mut order: Vec<usize> = (0..parsed.len()).collect();
        order.sort_by_key(|&at| std::cmp::Reverse(parsed[at].file_names.len()));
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
                        let facts = read(&parsed[at], packages.of_config(at));
                        let _ = results[at].set(facts);
                    }
                    drop(entered);
                    engine::held(&kept).push(scratch);
                };
                std::thread::Builder::new()
                    .stack_size(STACK_SIZE)
                    .spawn_scoped(scope, work)
                    .expect("the system starts a thread for each worker");
            }
        });
        results
            .into_iter()
            .map(|found| found.into_inner().expect("a worker reads every project"))
            .collect()
    }

    #[must_use]
    pub fn facts(&self, shared: &SharedConstants) -> Vec<ProjectFacts> {
        self.each_project(|config, dependencies| self.facts_at(config, dependencies, shared))
    }

    #[must_use]
    pub fn report_facts(&self) -> Vec<ReportFacts> {
        self.each_project(|config, dependencies| {
            self.with_project(config, dependencies, |mut project, files, scan, _| {
                report_facts_of(&mut project, files, scan)
            })
        })
    }
}
