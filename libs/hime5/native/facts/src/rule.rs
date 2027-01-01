use serde::Serialize;

pub const ACROSS_PACKAGES: &str = "If the packages involved do not depend on each other, move the owner into a package that all of them depend on instead of adding a dependency between them.";

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Rule {
    ConceptName,
    ConceptTag,
    DuplicateText,
    DuplicateValueSet,
    HandWrittenNames,
    LibraryShape,
    LibraryValueSet,
    OwnedLiteral,
    OwnerAnnotation,
    OwnerExtension,
    OwnerValueSet,
    RenamedType,
    SharedLiteral,
}
