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

    fn config_at(&self, path: &str) -> Result<Option<Config>, String> {
        let (parsed, _) = tsrs_tsoptions::get_parsed_command_line_of_config_file(
            path,
            None,
            None,
            &self.host,
            Some(&*self.host.shared),
        );
        let Some(parsed) = parsed.filter(|parsed| !parsed.file_names().is_empty()) else {
            return Ok(None);
        };
        if let Some(fault) = parsed.get_config_file_parsing_diagnostics().first() {
            let file = paths::relative(&self.root, path);
            let message = fault.localize();
            return Err(format!("{file} cannot be read: {message}"));
        }
        Ok(parsed.compiler_options().map(|options| Config {
            path: path.to_owned(),
            options,
            file_names: parsed.file_names().to_vec(),
        }))
    }

    fn fault_of(&self, file: P<SourceFile>) -> Option<String> {
        let fault = file.diagnostics().first()?;
        let (line, _) = syntax::position_at(file, fault.pos()?);
        let path = paths::relative(&self.root, file.file_name());
        let message = fault.localize();
        Some(format!("{path}:{line} does not parse: {message}"))
    }

    fn files_of(
        &self,
        program: &'static Program,
        config: &Config,
        faults: &mut Vec<String>,
    ) -> Vec<ProjectFile> {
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
            .filter(|file| names.contains(file.file_name()) && !file.is_declaration_file())
            .filter(|&file| {
                let fault = self.fault_of(file);
                let is_read = fault.is_none();
                faults.extend(fault);
                is_read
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
        read: impl FnOnce(&mut Project<'_>, &[ProjectFile], Scan, &Libraries<'_>) -> Found,
    ) -> (Found, Vec<String>) {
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
        let mut faults = Vec::new();
        let files = self.files_of(program, config, &mut faults);
        let entries: Vec<P<SourceFile>> = dependencies
            .iter()
            .filter(|dependency| dependency.is_marked)
            .filter_map(|dependency| program.get_source_file(dependency.root()))
            .collect();
        let mut project = Project::new(reader, &self.root, &files, &entries);
        let scan = scan_owners(&mut project, &files);
        let libraries = Libraries::new(|detail| {
            let loaded = (detail == Detail::Outline)
                .then(|| Arc::new(self.loaded_for(config, dependencies, program, &files)));
            self.library_of(config, dependencies, program, loaded)
        });
        (read(&mut project, &files, scan, &libraries), faults)
    }

    fn each_project<Found: Send + Sync>(
        &self,
        read: impl Fn(&Config, &[Dependency]) -> (Found, Vec<String>) + Sync,
    ) -> (Vec<Found>, Vec<String>) {
        let region = Region::new_scratch(FIRST_CHUNK);
        let (parsed, packages, mut faults) = tsrs_compiler::worker_pool().install(|| {
            let mut parsed: Vec<Config> = Vec::new();
            let mut faults = Vec::new();
            {
                let _scope = region.enter();
                for path in &self.configs {
                    match self.config_at(path) {
                        Ok(config) => parsed.extend(config),
                        Err(fault) => faults.push(fault),
                    }
                }
            }
            let used: Vec<&str> = parsed.iter().map(|config| config.path.as_str()).collect();
            let packages = Packages::on_disk(&self.root, &used);
            (parsed, packages, faults)
        });
        let mut order: Vec<usize> = (0..parsed.len()).collect();
        order.sort_by_key(|&at| std::cmp::Reverse(parsed[at].file_names.len()));
        let results: Vec<OnceLock<(Found, Vec<String>)>> =
            parsed.iter().map(|_| OnceLock::new()).collect();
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
        let read = results.into_iter().map(|found| {
            let (found, broken) = found.into_inner().expect("a worker reads every project");
            faults.extend(broken);
            found
        });
        let found = read.collect();
        faults.sort_unstable();
        faults.dedup();
        (found, faults)
    }

    #[must_use]
    pub fn facts(&self, shared: &SharedConstants) -> (Vec<ProjectFacts>, Vec<String>) {
        self.each_project(|config, dependencies| {
            self.with_project(config, dependencies, |project, files, scan, libraries| {
                facts_of(project, files, scan, libraries, shared)
            })
        })
    }

    #[must_use]
    pub fn report_facts(&self) -> (Vec<ProjectFacts>, Vec<ReportFacts>, Vec<String>) {
        let shared = SharedConstants::default();
        let (found, faults) = self.each_project(|config, dependencies| {
            self.with_project(config, dependencies, |project, files, scan, libraries| {
                let reported = report_facts_of(project, files, &scan);
                (facts_of(project, files, scan, libraries, &shared), reported)
            })
        });
        let (judged, reported) = found.into_iter().unzip();
        (judged, reported, faults)
    }
}
