use rustc_hash::FxHashMap;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use tsrs_ast::{SourceFile, SourceFileParseOptions};
use tsrs_core::P;
use tsrs_core::tspath::{self};
use tsrs_tsoptions::{
    ExtendedConfigCache, ExtendedConfigCacheEntry, ParseConfigHost, ParsedCommandLine,
};
use tsrs_vfs::FS;

const BYTES_PER_CHARACTER: usize = 10;

const SMALLEST_FILE_REGION: usize = 4 << 10;

const LARGEST_FILE_REGION: usize = 64 << 20;

pub fn held<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Default)]
pub(super) struct FileCache {
    pub(super) files:
        tsrs_core::collections::SyncMap<SourceFileParseOptions, Option<P<SourceFile>>>,
    in_flight: Mutex<FxHashMap<SourceFileParseOptions, Arc<Mutex<()>>>>,
}

impl FileCache {
    pub(super) fn get(
        &self,
        opts: &SourceFileParseOptions,
        parse: impl FnOnce() -> Option<P<SourceFile>>,
    ) -> Option<P<SourceFile>> {
        if let Some(file) = self.files.load(opts) {
            return file;
        }
        let slot = {
            let mut in_flight = held(&self.in_flight);
            if let Some(file) = self.files.load(opts) {
                return file;
            }
            Arc::clone(in_flight.entry(opts.clone()).or_default())
        };
        let _guard = held(&slot);
        if let Some(file) = self.files.load(opts) {
            return file;
        }
        let file = parse();
        self.files.store(opts.clone(), file);
        held(&self.in_flight).remove(opts);
        file
    }
}

#[derive(Default)]
pub(super) struct Shared {
    pub(super) references: tsrs_core::collections::SyncMap<String, Option<P<ParsedCommandLine>>>,
    pub(super) files: FileCache,
    pub(super) outlines: FileCache,
    extended_configs: tsrs_core::collections::SyncMap<tspath::Path, P<ExtendedConfigCacheEntry>>,
    pub(super) package_json_cache: OnceLock<P<tsrs_module::packagejson::InfoCache>>,
    module_resolutions:
        tsrs_core::collections::SyncMap<String, Arc<tsrs_module::SharedModuleResolutionCache>>,
    regions: Mutex<Vec<tsrs_core::arena::Region>>,
}

impl Shared {
    pub(super) fn keep<T>(&self, first_chunk: usize, make: impl FnOnce() -> T) -> T {
        let region = tsrs_core::arena::Region::new_in_large_slabs(first_chunk);
        let _scope = region.enter();
        let value = make();
        region.trim();
        held(&self.regions).push(region);
        value
    }

    fn keep_option<T>(&self, first_chunk: usize, make: impl FnOnce() -> Option<T>) -> Option<T> {
        let region = tsrs_core::arena::Region::new_in_large_slabs(first_chunk);
        let value = {
            let _scope = region.enter();
            make()
        }?;
        region.trim();
        held(&self.regions).push(region);
        Some(value)
    }

    pub(super) fn package_json_cache(
        &self,
        cwd: &str,
        fs: &dyn FS,
    ) -> P<tsrs_module::packagejson::InfoCache> {
        *self.package_json_cache.get_or_init(|| {
            self.keep(0, || {
                P::new(tsrs_module::packagejson::new_info_cache(
                    cwd,
                    fs.use_case_sensitive_file_names(),
                ))
            })
        })
    }

    pub(super) fn module_resolution_cache(
        &self,
        options: &tsrs_module::ResolverOptions<'_>,
    ) -> Arc<tsrs_module::SharedModuleResolutionCache> {
        let key = tsrs_module::module_resolution_inputs_key(options);
        if let Some(cache) = self.module_resolutions.load(&key) {
            return cache;
        }
        self.module_resolutions.load_or_store(key, Arc::default()).0
    }

    pub(super) fn keep_file(
        &self,
        size: usize,
        parse: impl FnOnce() -> Option<P<SourceFile>>,
    ) -> Option<P<SourceFile>> {
        let region = size
            .saturating_mul(BYTES_PER_CHARACTER)
            .saturating_add(SMALLEST_FILE_REGION);
        self.keep_option(region.min(LARGEST_FILE_REGION), || {
            tsrs_compiler::fileregions::parse_task(false, None, parse)
                .inspect(|&file| tsrs_binder::bind_source_file(file))
        })
    }
}

impl ExtendedConfigCache for Shared {
    fn get_extended_config(
        &self,
        file_name: &str,
        path: &tspath::Path,
        resolution_stack: &[tspath::Path],
        host: &dyn ParseConfigHost,
    ) -> P<ExtendedConfigCacheEntry> {
        if let Some(entry) = self.extended_configs.load(path) {
            return entry;
        }
        let entry = self.keep(0, || {
            tsrs_tsoptions::parse_extended_config(
                file_name,
                path.clone(),
                resolution_stack,
                host,
                Some(self),
            )
        });
        self.extended_configs.load_or_store(path.clone(), entry).0
    }
}
