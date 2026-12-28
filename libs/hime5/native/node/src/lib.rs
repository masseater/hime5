mod blood;
mod module_file;

use std::sync::OnceLock;

use napi::{Env, Error, Result};
use napi_derive::napi;

use crate::blood::Blood;
use crate::module_file::path_of;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn failed(error: &impl ToString) -> Error {
    Error::from_reason(error.to_string())
}

fn blood(env: Env) -> Result<&'static Blood> {
    static BLOOD: OnceLock<Blood> = OnceLock::new();
    if let Some(blood) = BLOOD.get() {
        return Ok(blood);
    }
    let url = env.get_module_file_name()?;
    let addon = path_of(&url).ok_or_else(|| failed(&format!("{url} is no file")))?;
    let blood = Blood::beside(&addon).map_err(|error| failed(&error))?;
    Ok(BLOOD.get_or_init(|| blood))
}

#[napi(catch_unwind)]
pub fn read(env: Env, root: String) -> Result<String> {
    hime5_analysis_core::read_repository(root, blood(env)?).map_err(|error| failed(&error))
}

#[napi(catch_unwind)]
pub fn tag(env: Env, root: String) -> Result<String> {
    hime5_analysis_core::tag_repository(root, blood(env)?).map_err(|error| failed(&error))
}

#[napi(catch_unwind)]
pub fn report(env: Env, root: String, json: bool) -> Result<String> {
    hime5_analysis_core::report_repository(root, json, blood(env)?).map_err(|error| failed(&error))
}
