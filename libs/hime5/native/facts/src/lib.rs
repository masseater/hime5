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
    Accepted, Candidate, Concept, ConceptDetail, ConceptKind, ConceptValues, Declared, Fallback,
    FileFacts, Fix, LooseLiteral, Owner, OwnerScan, Problem, ProjectFacts, ReportFacts, Scope,
    SiteOutcome, SlotKind, Standing, TagChange, TagProblem, TextConstant, Use, ValueSite,
    describe_concepts,
};
pub use markers::{CONCEPT_MARKER, DISTINCT_MARKER};
pub use place::{Place, Text};
pub use rule::{ACROSS_PACKAGES, Rule};
pub use shared::{SharedConstant, SharedConstants};
pub use strings::{compare, is_name};
pub use value::{
    MINIMUM_SET_SIZE, OwnedValue, Value, describe_values, has_text, is_subset, owned, same_values,
    unique,
};
pub use words::words_of;
