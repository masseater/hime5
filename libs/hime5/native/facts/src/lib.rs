mod facts;
mod markers;
pub mod paths;
mod place;
mod rule;
mod shared;
mod strings;
mod value;
mod words;

pub use facts::{
    Accepted, Concept, ConceptDetail, CopyProblem, Declared, Fallback, FileFacts, Fix,
    LooseLiteral, Naming, NewTag, Owner, OwnerScan, Problem, ProjectFacts, ReportFacts, Role,
    Scope, SiteOutcome, TagFix, TagProblem, TextConstant, Use, ValueSite, describe_concepts,
    distinct_concepts,
};
pub use markers::CONCEPT_MARKER;
pub use place::{Place, Text};
pub use rule::{ACROSS_PACKAGES, Rule, WIDER_SET};
pub use shared::{SharedConstant, SharedConstants};
pub use strings::is_name;
pub use value::{
    MINIMUM_SET_SIZE, OwnedValue, Value, are_nested, describe_values, has_text, is_subset, owned,
    same_values, unique,
};
pub use words::words_of;
