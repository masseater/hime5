use std::rc::Rc;

use hime5_facts::{Naming, Value, has_text, is_subset, same_values};
use tsrs_ast::{Kind, Node, SourceFile, Symbol};
use tsrs_checker::Type;
use tsrs_core::P;

use crate::concepts::ProjectFile;
use crate::reader::{Reader, Values, literal_union_of, literal_value_of};
use crate::syntax::{
    self, Key, Nodes, choices_of, collecting, enclosing_constant_of, held_type, holding_type,
    is_module_const, is_module_type, key_of, literal_value_at, source_file_of, spelled_values_in,
    types_written_on, unwrapped, wrapping,
};

pub struct Site {
    pub node: P<Node>,
    pub file: P<SourceFile>,
    pub start: u32,
    pub end: u32,
    pub values: Values,
    pub sources: Vec<P<Symbol>>,
    pub declared: Option<(Key, P<Node>)>,
    pub naming: Naming,
}

fn is_named_value(element: P<Node>) -> bool {
    match element.kind() {
        Kind::SpreadElement => element.expression().is_some_and(is_named_value),
        Kind::Identifier | Kind::PropertyAccessExpression | Kind::ElementAccessExpression => true,
        _ => false,
    }
}

fn writes_a_value(expression: P<Node>) -> bool {
    let expression = unwrapped(expression);
    let parts = match expression.kind() {
        Kind::SpreadElement => expression.expression().into_iter().collect(),
        Kind::ArrayLiteralExpression => expression.elements().to_vec(),
        _ => choices_of(expression),
    };
    literal_value_at(expression).is_some() || parts.into_iter().any(writes_a_value)
}

fn chosen_from(element: P<Node>) -> Vec<P<Node>> {
    let element = unwrapped(element);
    let choices = choices_of(element);
    if choices.is_empty() {
        return vec![element];
    }
    choices.into_iter().flat_map(chosen_from).collect()
}

fn names_a_property(property: P<Node>) -> bool {
    match property.kind() {
        Kind::ShorthandPropertyAssignment => true,
        Kind::SpreadAssignment => property.expression().is_some_and(is_named_value),
        Kind::PropertyAssignment => property.initializer().is_some_and(is_named_value),
        _ => false,
    }
}

fn is_const_initializer(object: P<Node>) -> bool {
    let outer = collecting(object);
    outer.parent().is_some_and(|parent| {
        parent.kind() == Kind::VariableDeclaration && parent.initializer() == Some(outer)
    })
}

fn keyed_types_of(node: P<Node>) -> Vec<P<Node>> {
    let Some(parent) = node.parent() else {
        return Vec::new();
    };
    match parent.kind() {
        Kind::IndexedAccessType => {
            let indexed = parent.as_indexed_access_type_node();
            if indexed.index_type == node {
                vec![indexed.object_type]
            } else {
                Vec::new()
            }
        }
        Kind::TypeReference => parent
            .type_arguments()
            .iter()
            .copied()
            .filter(|&argument| argument != node)
            .collect(),
        _ => Vec::new(),
    }
}

fn has_template_member(union: P<Node>) -> bool {
    syntax::union_members_of(union)
        .iter()
        .any(|member| member.kind() == Kind::TemplateLiteralType)
}

fn is_conditional_alias(declaration: P<Node>) -> bool {
    declaration.kind() == Kind::TypeAliasDeclaration
        && declaration
            .type_node()
            .is_some_and(|node| node.kind() == Kind::ConditionalType)
}

fn chained(node: P<Node>) -> P<Node> {
    let outer = wrapping(node);
    let call = outer
        .parent()
        .filter(|access| {
            access.kind() == Kind::PropertyAccessExpression && access.expression() == Some(outer)
        })
        .and_then(|access| {
            access.parent().filter(|call| {
                call.kind() == Kind::CallExpression && call.expression() == Some(access)
            })
        });
    call.map_or(outer, chained)
}

fn typed_constant_of(node: P<Node>) -> Option<P<Node>> {
    let constant = enclosing_constant_of(node)?;
    types_written_on(constant)
        .into_iter()
        .any(|typed| typed.pos() <= node.pos() && node.end() <= typed.end())
        .then_some(constant)
}

pub fn enclosing_declaration_of(node: P<Node>) -> Option<P<Node>> {
    let outer = if syntax::is_set_type(node) {
        holding_type(node)
    } else {
        chained(collecting(node))
    };
    outer.parent().filter(|&parent| {
        (is_module_const(parent) && parent.initializer() == Some(outer))
            || (parent.kind() == Kind::TypeAliasDeclaration
                && is_module_type(parent)
                && parent.type_node() == Some(outer))
    })
}

fn repeated_type_of(spread: P<Node>) -> Option<P<Node>> {
    let held = held_type(spread);
    (held != spread).then(|| element_type_of(held)).flatten()
}

fn element_type_of(element: P<Node>) -> Option<P<Node>> {
    match element.kind() {
        Kind::RestType => element.type_node().and_then(repeated_type_of),
        Kind::NamedTupleMember if element.as_named_tuple_member().dot_dot_dot_token.is_some() => {
            element.type_node().and_then(repeated_type_of)
        }
        Kind::NamedTupleMember | Kind::OptionalType | Kind::ParenthesizedType => {
            element.type_node().and_then(element_type_of)
        }
        _ => Some(element),
    }
}

fn is_declared_tuple(node: P<Node>) -> bool {
    node.kind() == Kind::TupleType
        && enclosing_declaration_of(node)
            .or_else(|| typed_constant_of(node))
            .is_some()
}

impl Reader<'_> {
    fn call_values_of(&mut self, call: P<Node>) -> Option<Values> {
        let t = self.type_at(call);
        let values = self.schema_type_of(t).and_then(literal_union_of)?;
        self.is_schema_call_with(call, &values).then_some(values)
    }

    fn selects_keys(&mut self, node: P<Node>, values: &[Value<'_>]) -> bool {
        keyed_types_of(node).into_iter().any(|keyed| {
            let t = self.type_from(keyed);
            let names = self.property_names_of(t);
            let names: Vec<_> = names.iter().map(|name| Value::Text(name)).collect();
            is_subset(values, &names)
        })
    }

    fn filters_by(&mut self, node: P<Node>) -> bool {
        let mut argument = node;
        while let Some(parent) = argument.parent() {
            if parent.kind() == Kind::TypeReference
                && parent
                    .type_arguments()
                    .iter()
                    .position(|&found| found == argument)
                    .is_some_and(|position| position > 0)
                && self
                    .symbol_at(parent.as_type_reference_node().type_name)
                    .is_some_and(|symbol| {
                        symbol
                            .declarations()
                            .iter()
                            .any(|&found| is_conditional_alias(found))
                    })
            {
                return true;
            }
            argument = parent;
        }
        false
    }

    fn union_values_of(&mut self, node: P<Node>) -> Option<Values> {
        if has_template_member(node) {
            return None;
        }
        let t = self.type_from(node);
        let values = literal_union_of(t)?;
        let spelled = spelled_values_in(node);
        if !values.iter().any(|value| spelled.contains(value)) {
            return None;
        }
        (!self.selects_keys(node, &values) && !self.filters_by(node)).then_some(values)
    }

    fn has_elements_of_one_kind(&mut self, tuple: P<Node>) -> bool {
        let mut choices: Option<Values> = None;
        let mut fixed = Vec::new();
        let are_alike = tuple.elements().iter().all(|&element| {
            let Some(held) = element_type_of(element) else {
                return true;
            };
            let t = self.type_from(held);
            if let Some(value) = literal_value_of(t) {
                fixed.push(value);
                return true;
            }
            let Some(values) = literal_union_of(t).filter(|_| held.kind() == Kind::UnionType)
            else {
                return false;
            };
            same_values(choices.get_or_insert_with(|| Rc::clone(&values)), &values)
        });
        are_alike && choices.is_none_or(|choices| is_subset(&fixed, &choices))
    }

    fn tuple_values_of(&mut self, node: P<Node>) -> Option<Values> {
        let t = self.type_from(node);
        let values = self.finite_values_of(t)?;
        let spelled = spelled_values_in(node);
        let is_spelled = values.iter().any(|value| spelled.contains(value));
        (is_spelled && self.has_elements_of_one_kind(node) && !self.filters_by(node))
            .then_some(values)
    }

    fn constant_list_values_of(&mut self, list: P<Node>) -> Option<Values> {
        enclosing_declaration_of(list)?;
        self.list_values_of(list)
    }

    fn types_a_property_of(&mut self, object: P<Node>) -> bool {
        let is_typed = enclosing_declaration_of(object)
            .is_none_or(|constant| !types_written_on(constant).is_empty());
        object
            .properties()
            .iter()
            .filter(|property| property.kind() == Kind::PropertyAssignment)
            .filter_map(|property| property.initializer())
            .any(|value| {
                self.asserts_a_finite_type(value)
                    || is_typed
                        && (self.has_finite_context(value)
                            || self.is_typed_by_context(value)
                            || self.handed_type_of(value).is_some())
            })
    }

    fn asserts_a_finite_type(&mut self, element: P<Node>) -> bool {
        syntax::asserted_type_of(element).is_some_and(|asserted| {
            let t = self.type_from(asserted);
            self.finite_values_of(t).is_some()
        })
    }

    fn writes_a_member_of(&mut self, t: P<Type>, written: P<Node>) -> bool {
        let accepted = self.accepted_by(t);
        chosen_from(written).into_iter().any(|chosen| {
            literal_value_at(chosen).is_some_and(|value| {
                accepted.holds_all(&[value.into()]) && !accepted.takes_any(value)
            })
        })
    }

    fn is_typed_by_context(&mut self, value: P<Node>) -> bool {
        self.contextual_type(value)
            .is_some_and(|t| self.writes_a_member_of(t, value))
    }

    fn is_given_to_a_list(&mut self, array: P<Node>) -> bool {
        let Some(t) = self.contextual_type(array) else {
            return false;
        };
        let lists = if t.is_union() { t.types() } else { &[t] };
        lists.iter().any(|&list| {
            self.element_type_of(list).is_some_and(|element| {
                let mut written = array.elements().iter();
                written.any(|&held| self.writes_a_member_of(element, held))
            })
        })
    }

    fn site_values_of(&mut self, node: P<Node>) -> Option<Values> {
        match node.kind() {
            Kind::UnionType => self.union_values_of(node),
            Kind::TupleType => self.tuple_values_of(node),
            Kind::EnumDeclaration => {
                let t = self.type_at(node.name()?);
                literal_union_of(t).filter(|values| has_text(values.iter().copied()))
            }
            Kind::ArrayLiteralExpression => {
                let is_given = enclosing_declaration_of(node)
                    .is_none_or(|constant| !types_written_on(constant).is_empty());
                let mut elements = node.elements().iter().copied().flat_map(chosen_from);
                if !writes_a_value(node)
                    || node
                        .elements()
                        .iter()
                        .any(|&element| self.asserts_a_finite_type(element))
                    || is_given
                        && (elements.any(|element| self.has_finite_context(element))
                            || self.is_given_to_a_list(node))
                {
                    return None;
                }
                let t = self.type_at(node);
                let values = self
                    .finite_values_of(t)
                    .or_else(|| self.constant_list_values_of(node));
                values.filter(|_| !(is_given && self.has_finite_context(node)))
            }
            Kind::ObjectLiteralExpression => {
                if self.types_a_property_of(node) {
                    return None;
                }
                if !is_const_initializer(node)
                    || node
                        .properties()
                        .iter()
                        .all(|&property| names_a_property(property))
                {
                    return None;
                }
                let t = self.type_at(node);
                self.object_values_of(t)
                    .filter(|_| !self.has_finite_context(node))
            }
            _ => self
                .call_values_of(node)
                .filter(|_| !self.has_finite_context(node)),
        }
    }

    fn site_sources_of(&mut self, node: P<Node>, values: &[Value<'_>]) -> Vec<P<Symbol>> {
        let scope = node
            .parent()
            .filter(|parent| parent.kind() == Kind::TypeReference)
            .unwrap_or(node);
        let within = self.referenced_symbols(node);
        self.referenced_symbols(scope)
            .iter()
            .copied()
            .filter(|&symbol| {
                !symbol.declarations().contains(&node)
                    && self
                        .source_values_of(symbol)
                        .is_some_and(|held| within.contains(&symbol) || is_subset(values, &held))
            })
            .collect()
    }

    fn typed_by(&mut self, union: P<Node>, values: &[Value<'_>]) -> Option<(P<Node>, Values)> {
        let constant = typed_constant_of(union)?;
        let t = self.type_at(constant.name()?);
        self.container_values_of(t)
            .or_else(|| self.record_values_of(t))
            .filter(|held| is_subset(held, values))
            .map(|held| (constant, held))
    }

    fn set_spelled_in_types_of(&mut self, constant: P<Node>) -> Option<Values> {
        let mut unions = Vec::new();
        for written in types_written_on(constant) {
            syntax::walk_from(written, &mut |node| {
                if node.kind() == Kind::UnionType {
                    unions.push(node);
                }
            });
        }
        unions.into_iter().find_map(|union| {
            let values = self.union_values_of(union)?;
            let (_, held) = self.typed_by(union, &values)?;
            (same_values(&held, &values) && self.site_sources_of(union, &values).is_empty())
                .then_some(values)
        })
    }

    pub fn own_values_of(&mut self, declaration: P<Node>) -> Option<Values> {
        if declaration.kind() != Kind::TypeAliasDeclaration {
            return self
                .declared_const_values_of(declaration)
                .or_else(|| self.set_spelled_in_types_of(declaration));
        }
        let type_node = declaration.type_node()?;
        let held = held_type(type_node);
        if held.kind() == Kind::TupleType && !self.has_elements_of_one_kind(held) {
            return None;
        }
        let t = self.type_at(declaration.name()?);
        let values = self
            .finite_values_of(t)
            .or_else(|| self.set_element_values_of(t))?;
        let spelled = spelled_values_in(type_node);
        values
            .iter()
            .any(|value| spelled.contains(value))
            .then_some(values)
    }

    fn naming_of(&mut self, declaration: P<Node>, is_typed_by_hand: bool) -> Naming {
        let Some(id) = self.concept_id_of(declaration) else {
            return Naming::Untagged;
        };
        let id = id.as_str().into();
        if is_typed_by_hand || self.raw_values_of(declaration).is_some() {
            Naming::Concept(id)
        } else {
            Naming::Tagged(id)
        }
    }

    fn wrapping_schema_of(&mut self, node: P<Node>, values: &[Value<'_>]) -> Option<P<Node>> {
        let constant = enclosing_constant_of(node).filter(|_| syntax::is_call(node))?;
        self.declared_const_values_of(constant)
            .is_some_and(|held| is_subset(values, &held))
            .then_some(constant)
    }

    fn site_at(&mut self, node: P<Node>, values: Values) -> Site {
        let file = source_file_of(node);
        let sources = self.site_sources_of(node, &values);
        let holder =
            enclosing_declaration_of(node).or_else(|| self.wrapping_schema_of(node, &values));
        let typed = if holder.is_none() {
            self.typed_by(node, &values)
        } else {
            None
        };
        let is_typed_by_hand = holder.is_none() && sources.is_empty();
        let is_wider = typed
            .as_ref()
            .is_some_and(|(_, held)| !same_values(held, &values));
        let enclosing = holder.or_else(|| typed.map(|(constant, _)| constant));
        Site {
            node,
            file,
            start: syntax::start_of(node, file),
            end: syntax::end_of(node),
            values,
            sources,
            declared: enclosing.and_then(|found| Some((key_of(found)?, found))),
            naming: enclosing
                .filter(|_| !is_wider)
                .map_or(Naming::Untagged, |found| {
                    self.naming_of(found, is_typed_by_hand)
                }),
        }
    }

    fn sites_among(&mut self, nodes: &Nodes) -> Vec<Site> {
        let mut found: Vec<(usize, Site)> = Vec::new();
        for candidate in nodes.candidates.iter().rev() {
            let holds = |&(index, _): &(usize, Site)| index <= candidate.end;
            if found.last().is_some_and(holds) && !is_declared_tuple(candidate.node) {
                continue;
            }
            if let Some(values) = self.site_values_of(candidate.node) {
                while found.pop_if(|last| holds(last)).is_some() {}
                let site = self.site_at(candidate.node, values);
                found.push((candidate.index, site));
            }
        }
        found.into_iter().rev().map(|(_, site)| site).collect()
    }
}

pub fn sites_in(reader: &mut Reader<'_>, files: &[ProjectFile]) -> Vec<Site> {
    files
        .iter()
        .flat_map(|file| reader.sites_among(&file.nodes))
        .collect()
}
