use napi::{Error, Result};
use napi_derive::napi;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn answered(answer: std::io::Result<String>) -> Result<String> {
    answer.map_err(|error| Error::from_reason(error.to_string()))
}

#[napi(catch_unwind)]
pub fn read(root: String) -> Result<String> {
    answered(hime5_analysis_core::read_repository(root))
}

#[napi(catch_unwind)]
pub fn tag(root: String) -> Result<String> {
    answered(hime5_analysis_core::tag_repository(root))
}

#[napi(catch_unwind)]
pub fn report(root: String, json: bool) -> Result<String> {
    answered(hime5_analysis_core::report_repository(root, json))
}
