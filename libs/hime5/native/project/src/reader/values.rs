use hime5_facts::{MINIMUM_SET_SIZE, Value, unique};
use std::rc::Rc;
use tsrs_checker::{LiteralValue, Type, TypeFlags};
use tsrs_core::P;

pub type Values = Rc<[Value<'static>]>;

pub fn literal_value_of(t: P<Type>) -> Option<Value<'static>> {
    if !t.is_string_literal() && !t.is_number_literal() {
        return None;
    }
    match t.as_literal_type().value() {
        Some(LiteralValue::String(text)) => Some(Value::Text(text)),
        Some(LiteralValue::Number(number)) => Value::finite(number.0),
        _ => None,
    }
}

pub fn literals_of(t: P<Type>) -> Vec<Value<'static>> {
    let members = if t.is_union() { t.types() } else { &[t] };
    members
        .iter()
        .copied()
        .filter_map(literal_value_of)
        .collect()
}

pub fn literal_values_of(types: impl Iterator<Item = P<Type>>) -> Option<Values> {
    let mut values = Vec::new();
    for t in types {
        values.push(literal_value_of(t)?);
    }
    set_of(values)
}

pub fn names_text(t: P<Type>, text: &str) -> bool {
    let members = if t.is_union() { t.types() } else { &[t] };
    members
        .iter()
        .any(|&member| literal_value_of(member) == Some(Value::Text(text)))
}

pub fn set_of(values: Vec<Value<'static>>) -> Option<Values> {
    let count = values.len();
    let values = unique(values);
    (count >= MINIMUM_SET_SIZE && values.len() == count).then(|| values.into())
}

fn is_present(member: P<Type>) -> bool {
    !member.flags().intersects(TypeFlags::Nullable)
}

pub fn present_member_of(t: P<Type>) -> P<Type> {
    if !t.is_union() {
        return t;
    }
    let mut present = t
        .types()
        .iter()
        .copied()
        .filter(|&member| is_present(member));
    match (present.next(), present.next()) {
        (Some(only), None) => only,
        _ => t,
    }
}

pub fn literal_union_of(t: P<Type>) -> Option<Values> {
    if !t.is_union() {
        return None;
    }
    literal_values_of(
        t.types()
            .iter()
            .copied()
            .filter(|&member| is_present(member)),
    )
}

pub fn vocabulary_of(t: P<Type>) -> Option<Values> {
    let values = literals_of(t);
    (values.len() >= MINIMUM_SET_SIZE).then(|| values.into())
}
