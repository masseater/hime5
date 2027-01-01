mod facts;
mod markers;
pub mod paths;
mod place;
mod rule;
mod strings;
mod value;
mod words;

pub use facts::{
    Accepted, Blocker, Candidate, Comparison, Concept, ConceptDetail, ConceptKind, ConceptValues,
    Fallback, FileFacts, Fix, LooseLiteral, MissingTag, NewTag, Owner, OwnerScan, Problem,
    ProjectFacts, ReportFacts, Scope, SiteOutcome, SlotKind, TagChange, TagProblem, Unowned, Use,
    describe_concepts,
};
pub use markers::{CONCEPT_MARKER, DISTINCT_MARKER};
pub use place::{Place, Text};
pub use rule::{ACROSS_PACKAGES, Rule};
pub use strings::{compare, is_name};
pub use value::{
    MINIMUM_SET_SIZE, OwnedValue, Value, describe_values, has_text, is_subset, owned, same_values,
    unique,
};
pub use words::words_of;
