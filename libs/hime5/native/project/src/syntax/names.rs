use tsrs_ast::{Node, Symbol};
use tsrs_core::P;

pub fn display_name(symbol: P<Symbol>) -> std::borrow::Cow<'static, str> {
    let name = tsrs_ast::symbol_name(symbol);
    if name.starts_with(tsrs_ast::INTERNAL_SYMBOL_NAME_PREFIX) {
        return std::borrow::Cow::Owned(tsrs_ast::escape_internal_symbol_name(name));
    }
    std::borrow::Cow::Borrowed(name)
}

pub fn stated_name_of(name: P<Node>) -> Option<std::borrow::Cow<'static, str>> {
    tsrs_ast::try_get_text_of_property_name(name).map(Into::into)
}
