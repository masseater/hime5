use hime5_core::{Context, Finding, Read, Refused, Rule, plugin};
use serde::Deserialize;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

pub struct SmallOwner;

#[derive(Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SmallOwnerOptions {
    minimum: usize,
}

impl Default for SmallOwnerOptions {
    fn default() -> Self {
        Self { minimum: 3 }
    }
}

impl Rule for SmallOwner {
    type Read = Read;
    type Options = SmallOwnerOptions;
    const NAME: &'static str = "small-owner";
    const DESCRIPTION: &'static str = "An owner holds at least a number of values";

    fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
        let minimum = context.options().minimum;
        let found: Vec<Finding> = context
            .read()
            .owners
            .iter()
            .filter(|owner| owner.values.len() < minimum)
            .map(|owner| Finding {
                file: owner.file.clone(),
                line: Some(owner.line),
                column: Some(owner.column),
                message: format!("{} holds fewer than {minimum} values", owner.id),
                ..Finding::default()
            })
            .collect();
        for finding in found {
            context.report(finding);
        }
        Ok(())
    }
}

plugin!(SmallOwner);
