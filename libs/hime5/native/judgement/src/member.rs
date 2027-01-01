use std::cmp::Ordering;

use hime5_facts::{Concept, Place};
use serde::{Serialize, Serializer};

pub fn as_text<S: Serializer>(place: &Place, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_str(place)
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct Member<'facts> {
    #[serde(rename = "conceptId")]
    pub id: &'facts str,
    pub name: &'facts str,
    pub package: Option<&'facts str>,
    #[serde(serialize_with = "as_text")]
    pub location: &'facts Place,
}

impl<'facts> From<&'facts Concept> for Member<'facts> {
    fn from(concept: &'facts Concept) -> Self {
        Member {
            id: &concept.id,
            name: &concept.name,
            package: concept.package.as_deref(),
            location: &concept.place,
        }
    }
}

pub fn by_id_and_place(left: &Member<'_>, right: &Member<'_>) -> Ordering {
    (left.id, left.location).cmp(&(right.id, right.location))
}
