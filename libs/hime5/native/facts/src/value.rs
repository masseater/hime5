use std::cmp::Ordering;
use std::hash::{Hash, Hasher};

use rustc_hash::FxHashSet;
use serde::{Serialize, Serializer};

use crate::strings::is_name;

const LARGEST_INTEGER: f64 = 9_007_199_254_740_991.0;

#[derive(Clone, Copy, Debug)]
pub enum Value<'text> {
    Text(&'text str),
    Number(f64),
}

fn bits(number: f64) -> u64 {
    if number == 0.0 {
        0
    } else if number.is_nan() {
        f64::NAN.to_bits()
    } else {
        number.to_bits()
    }
}

impl PartialEq for Value<'_> {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Value::Text(left), Value::Text(right)) => left == right,
            (Value::Number(left), Value::Number(right)) => bits(*left) == bits(*right),
            _ => false,
        }
    }
}

impl Eq for Value<'_> {}

impl PartialOrd for Value<'_> {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for Value<'_> {
    fn cmp(&self, other: &Self) -> Ordering {
        match (self, other) {
            (Value::Text(left), Value::Text(right)) => left.cmp(right),
            (Value::Number(left), Value::Number(right)) => bits(*left).cmp(&bits(*right)),
            (Value::Text(_), Value::Number(_)) => Ordering::Less,
            (Value::Number(_), Value::Text(_)) => Ordering::Greater,
        }
    }
}

impl Hash for Value<'_> {
    fn hash<H: Hasher>(&self, state: &mut H) {
        match self {
            Value::Text(text) => text.hash(state),
            Value::Number(number) => bits(*number).hash(state),
        }
    }
}

impl Value<'_> {
    #[must_use]
    pub fn finite(number: f64) -> Option<Self> {
        number.is_finite().then_some(Self::Number(number))
    }

    #[must_use]
    pub fn may_coincide(self) -> bool {
        match self {
            Self::Text(text) => !is_name(text),
            Self::Number(_) => true,
        }
    }
}

#[derive(Clone, Debug)]
pub enum OwnedValue {
    Text(Box<str>),
    Number(f64),
}

impl OwnedValue {
    #[must_use]
    pub fn borrowed(&self) -> Value<'_> {
        match self {
            Self::Text(text) => Value::Text(text),
            Self::Number(number) => Value::Number(*number),
        }
    }
}

impl PartialEq for OwnedValue {
    fn eq(&self, other: &Self) -> bool {
        self.borrowed() == other.borrowed()
    }
}

impl Eq for OwnedValue {}

impl Hash for OwnedValue {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.borrowed().hash(state);
    }
}

impl From<Value<'_>> for OwnedValue {
    fn from(value: Value<'_>) -> Self {
        match value {
            Value::Text(text) => Self::Text(text.into()),
            Value::Number(number) => Self::Number(number),
        }
    }
}

impl<'value> From<&'value OwnedValue> for Value<'value> {
    fn from(value: &'value OwnedValue) -> Self {
        value.borrowed()
    }
}

impl Serialize for OwnedValue {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Text(text) => serializer.serialize_str(text),
            Self::Number(number) if number.fract() == 0.0 && number.abs() <= LARGEST_INTEGER => {
                serializer.serialize_i64(*number as i64)
            }
            Self::Number(number) => serializer.serialize_f64(*number),
        }
    }
}

const SMALL: usize = 8;
pub const MINIMUM_SET_SIZE: usize = 2;

#[must_use]
pub fn owned(values: &[Value<'_>]) -> Vec<OwnedValue> {
    values.iter().copied().map(OwnedValue::from).collect()
}

pub fn unique<Item: Clone + Eq + Hash>(items: impl IntoIterator<Item = Item>) -> Vec<Item> {
    let mut seen = FxHashSet::default();
    items
        .into_iter()
        .filter(|item| seen.insert(item.clone()))
        .collect()
}

pub fn is_subset<Item: Eq + Hash>(subset: &[Item], superset: &[Item]) -> bool {
    if subset.len().min(superset.len()) <= SMALL {
        return subset.iter().all(|item| superset.contains(item));
    }
    let held: FxHashSet<&Item> = superset.iter().collect();
    subset.iter().all(|item| held.contains(item))
}

pub fn same_values<Item: Eq + Hash>(left: &[Item], right: &[Item]) -> bool {
    is_subset(left, right) && is_subset(right, left)
}

pub fn are_nested<Item: Eq + Hash>(left: &[Item], right: &[Item]) -> bool {
    is_subset(left, right) || is_subset(right, left)
}

pub fn has_text<'text>(values: impl IntoIterator<Item: Into<Value<'text>>>) -> bool {
    values
        .into_iter()
        .any(|value| matches!(value.into(), Value::Text(_)))
}

fn described(value: Value<'_>) -> String {
    match value {
        Value::Text(text) => serde_json::Value::from(text).to_string(),
        Value::Number(number) => dragonbox_ecma::Buffer::new().format(number).to_owned(),
    }
}

pub fn describe_values<'text>(values: impl IntoIterator<Item: Into<Value<'text>>>) -> String {
    values
        .into_iter()
        .map(|value| described(value.into()))
        .collect::<Vec<_>>()
        .join(" | ")
}

#[cfg(test)]
mod tests {
    use super::same_values;

    #[test]
    fn compares_two_lists_by_the_values_they_hold() {
        assert!(same_values(&["a", "b"], &["b", "a"]));
        assert!(same_values(&["a", "b"], &["a", "b", "b"]));
        assert!(!same_values(&["a", "a"], &["a", "b"]));
    }
}
