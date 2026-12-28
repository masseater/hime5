#![expect(
    unsafe_code,
    reason = "The Blood library is called through its C interface."
)]

use std::ffi::{CStr, c_char, c_void};
use std::path::Path;
use std::ptr;
use std::slice;

use hime5_analysis_core::{Inputs, Listing, Packages};
use libloading::{Error, Library};
use serde::de::DeserializeOwned;

const ANSWERED: u8 = 1;
const NOTHING: u8 = 2;

type AskWithOne = unsafe extern "C" fn(*const u8, usize, u64) -> u8;
type AskWithTwo = unsafe extern "C" fn(*const u8, usize, *const u8, usize, u64) -> u8;
type LastTrap = unsafe extern "C" fn() -> *const c_char;

#[repr(C)]
struct Receiver {
    receive: unsafe extern "C" fn(*mut c_void, *const u8, usize),
    target: *mut c_void,
}

unsafe extern "C" fn receive(target: *mut c_void, bytes: *const u8, length: usize) {
    unsafe { *target.cast::<Vec<u8>>() = slice::from_raw_parts(bytes, length).to_vec() }
}

pub struct Blood {
    outline: AskWithOne,
    listing: AskWithOne,
    packages: AskWithTwo,
    last_trap: LastTrap,
    _library: Library,
}

impl Blood {
    pub fn beside(addon: &Path) -> Result<Self, Error> {
        let platform = addon.file_name().unwrap_or_default().to_string_lossy();
        let platform = platform.trim_start_matches("hime5");
        let file = addon.with_file_name(format!("hime5-blood{platform}"));
        unsafe {
            let library = Library::new(file)?;
            Ok(Self {
                outline: *library.get(c"hime5_outline")?,
                listing: *library.get(c"hime5_listing")?,
                packages: *library.get(c"hime5_packages")?,
                last_trap: *library.get(c"blood_last_trap_msg")?,
                _library: library,
            })
        }
    }

    fn answer(&self, ask: impl FnOnce(u64) -> u8) -> Option<Vec<u8>> {
        let mut answer = Vec::new();
        let receiver = Receiver {
            receive,
            target: ptr::from_mut(&mut answer).cast(),
        };
        match ask(ptr::from_ref(&receiver) as u64) {
            ANSWERED => Some(answer),
            NOTHING => None,
            _ => {
                let trap = unsafe { CStr::from_ptr((self.last_trap)()) };
                panic!("{}", trap.to_string_lossy())
            }
        }
    }
}

fn read<Found: DeserializeOwned>(answer: Option<Vec<u8>>) -> Found {
    serde_json::from_slice(&answer.unwrap_or_default()).expect("Blood answers in the agreed form")
}

impl Inputs for Blood {
    fn listing(&self, root: &str) -> Listing {
        read(self.answer(|to| unsafe { (self.listing)(root.as_ptr(), root.len(), to) }))
    }

    fn packages(&self, root: &str, configs: &[String]) -> Packages {
        let configs = configs.join("\0");
        read(self.answer(|to| unsafe {
            (self.packages)(
                root.as_ptr(),
                root.len(),
                configs.as_ptr(),
                configs.len(),
                to,
            )
        }))
    }

    fn outline(&self, text: &str) -> Option<String> {
        let outline = self.answer(|to| unsafe { (self.outline)(text.as_ptr(), text.len(), to) })?;
        Some(String::from_utf8(outline).expect("an outline is a part of a text"))
    }
}
