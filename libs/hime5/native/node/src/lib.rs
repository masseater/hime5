use napi::{Error, Result};
use napi_derive::napi;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn answered(answer: std::io::Result<String>) -> Result<String> {
    answer.map_err(|error| Error::from_reason(error.to_string()))
}

#[napi(catch_unwind)]
pub fn read(root: String, shared_constants: String, reported: Vec<String>) -> Result<String> {
    answered(hime5_repository::read(root, shared_constants, reported))
}

#[napi(catch_unwind)]
pub fn report(root: String, json: bool) -> Result<String> {
    answered(hime5_repository::report(root, json))
}
