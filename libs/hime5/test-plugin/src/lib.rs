use hime5_core::{Context, Finding, Read, Rule, plugin};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

const MINIMUM_VALUES: usize = 3;

pub struct SmallOwner;

impl Rule for SmallOwner {
    type Read = Read;
    const NAME: &'static str = "small-owner";
    const DESCRIPTION: &'static str = "An owner holds at least a number of values";

    fn check(&self, context: &mut Context<'_, Self::Read>) {
        let minimum = context
            .options()
            .get("minimum")
            .and_then(serde_json::Value::as_u64)
            .and_then(|written| usize::try_from(written).ok())
            .unwrap_or(MINIMUM_VALUES);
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
    }
}

plugin!(SmallOwner);
