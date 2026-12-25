use rustc_hash::FxHashSet;

const RECENT: usize = 4;
const BYTE_ORDER_MARK: char = '\u{feff}';
const IMPORT: &[u8] = b"import";
const VALUE_STATEMENT: &str = "0;";

#[derive(Clone, Copy, PartialEq, Eq)]
enum Token<'text> {
    None,
    Word(&'text str),
    Text,
    Mark(u8),
}

enum Brace {
    Kept,
    Block,
    Emptied,
}

struct Outliner<'text> {
    text: &'text str,
    at: usize,
    copied: usize,
    outline: String,
    recent: [Token<'text>; RECENT],
    imports: Vec<&'text str>,
    kept_imports: FxHashSet<&'text str>,
    values: FxHashSet<&'text str>,
    names_a_block: bool,
    is_module: bool,
    is_broken: bool,
}

const fn is_word(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'$') || !byte.is_ascii()
}

fn opens_a_block(word: &str) -> bool {
    matches!(word, "namespace" | "module")
}

fn declares_a_value(word: &str) -> bool {
    matches!(word, "const" | "let" | "var" | "function" | "class")
}

fn only_exports_in(body: &str) -> Option<impl Iterator<Item = &str>> {
    let list = body
        .trim_start()
        .strip_prefix("export")?
        .trim_start()
        .strip_prefix('{')?;
    let (names, rest) = list.split_once('}')?;
    let is_alone = rest
        .trim_start()
        .trim_start_matches(';')
        .trim_start()
        .starts_with('}');
    is_alone.then(|| {
        names
            .split(',')
            .filter_map(|name| name.split_ascii_whitespace().next())
    })
}

impl<'text> Outliner<'text> {
    fn new(text: &'text str) -> Self {
        Self {
            text,
            at: if text.starts_with(BYTE_ORDER_MARK) {
                BYTE_ORDER_MARK.len_utf8()
            } else {
                0
            },
            copied: 0,
            outline: String::new(),
            recent: [Token::None; RECENT],
            imports: Vec::new(),
            kept_imports: FxHashSet::default(),
            values: FxHashSet::default(),
            names_a_block: false,
            is_module: false,
            is_broken: false,
        }
    }

    fn byte(&self) -> Option<u8> {
        self.text.as_bytes().get(self.at).copied()
    }

    const fn push(&mut self, token: Token<'text>) {
        self.recent.rotate_right(1);
        self.recent[0] = token;
    }

    fn skip_comment(&mut self) -> bool {
        let rest = &self.text.as_bytes()[self.at..];
        if rest.starts_with(b"//") {
            self.at += memchr::memchr(b'\n', rest).unwrap_or(rest.len());
            return true;
        }
        if rest.starts_with(b"/*") {
            self.at += memchr::memmem::find(&rest[2..], b"*/").map_or(rest.len(), |end| end + 4);
            return true;
        }
        false
    }

    fn drop_comment(&mut self) -> bool {
        let start = self.at;
        if !self.skip_comment() {
            return false;
        }
        if self.recent[0] != Token::None {
            let text = self.text;
            self.outline.push_str(&text[self.copied..start]);
            self.outline.push(if text[start..self.at].contains('\n') {
                '\n'
            } else {
                ' '
            });
            self.copied = self.at;
        }
        true
    }

    fn skip_string(&mut self, quote: u8) {
        self.at += 1;
        while let Some(byte) = self.byte() {
            self.at += if byte == b'\\' { 2 } else { 1 };
            if byte == quote {
                return;
            }
        }
    }

    fn skip_template(&mut self) {
        self.at += 1;
        while let Some(byte) = self.byte() {
            if self.text.as_bytes()[self.at..].starts_with(b"${") {
                self.at += 1;
                self.skip_group(b'{', b'}');
                continue;
            }
            self.at += if byte == b'\\' { 2 } else { 1 };
            if byte == b'`' {
                return;
            }
        }
    }

    fn skip_opaque(&mut self, byte: u8) -> bool {
        match byte {
            b'/' => return self.skip_comment(),
            b'"' | b'\'' => self.skip_string(byte),
            b'`' => self.skip_template(),
            _ => return false,
        }
        true
    }

    fn starts_an_import(&self) -> bool {
        let bytes = self.text.as_bytes();
        bytes[self.at..].starts_with(IMPORT)
            && !is_word(bytes[self.at - 1])
            && self.text[self.at + IMPORT.len()..]
                .trim_start()
                .strip_prefix('(')
                .is_some_and(|rest| rest.trim_start().starts_with(['"', '\'']))
    }

    fn keep_import(&mut self) {
        let start = self.at;
        self.at += IMPORT.len();
        self.skip_group(b'(', b')');
        self.imports.push(&self.text[start..self.at]);
    }

    fn skip_group(&mut self, opening: u8, closing: u8) {
        let mut depth = 0_usize;
        while let Some(byte) = self.byte() {
            if self.skip_opaque(byte) {
                continue;
            }
            if byte == IMPORT[0] && self.starts_an_import() {
                self.keep_import();
                continue;
            }
            self.at += 1;
            if byte == opening {
                depth += 1;
            } else if byte == closing {
                depth -= 1;
                if depth == 0 {
                    return;
                }
            }
        }
        self.is_broken = true;
    }

    fn brace(&self) -> Brace {
        use Token::{Mark, Text, Word};
        match self.recent {
            [Word("import" | "export" | "const" | "let" | "var"), ..]
            | [Word("type"), Word("import" | "export"), ..]
            | [Word("with" | "assert") | Mark(b','), Text, ..]
            | [Text, Word("module"), ..]
            | [Word("global"), Word("declare"), ..]
            | [Word(_), Word("enum"), ..]
            | [Mark(b','), Word(_), Word("import"), ..]
            | [Mark(b','), Word(_), Word("type"), Word("import")] => Brace::Kept,
            [Word(name), ..] if self.names_a_block && !opens_a_block(name) => Brace::Block,
            _ => Brace::Emptied,
        }
    }

    fn only_exports_values(&self) -> bool {
        only_exports_in(&self.text[self.at..])
            .is_some_and(|mut names| names.any(|name| self.values.contains(name)))
    }

    fn open(&mut self) {
        match self.brace() {
            Brace::Kept => self.skip_group(b'{', b'}'),
            Brace::Block => {
                self.at += 1;
                self.names_a_block = false;
                if self.only_exports_values() {
                    self.outline.push_str(&self.text[self.copied..self.at]);
                    self.outline.push_str(VALUE_STATEMENT);
                    self.copied = self.at;
                }
                self.push(Token::Mark(b'{'));
                self.block(true);
            }
            Brace::Emptied => {
                let opened = self.at;
                self.imports.clear();
                self.skip_group(b'{', b'}');
                if !self.is_broken {
                    self.outline.push_str(&self.text[self.copied..=opened]);
                    self.copied = self.at - 1;
                    for import in &self.imports {
                        if self.kept_imports.insert(import) {
                            self.outline.extend(["_:", import, ";"]);
                        }
                    }
                }
            }
        }
        self.names_a_block = false;
        self.push(Token::Mark(b'}'));
    }

    fn word(&mut self, is_nested: bool) {
        let start = self.at;
        while self.byte().is_some_and(is_word) {
            self.at += 1;
        }
        let word = &self.text[start..self.at];
        let is_member = self.recent[0] == Token::Mark(b'.');
        self.names_a_block |= opens_a_block(word) && !is_member;
        self.push(Token::Word(word));
        if is_nested || is_member {
            return;
        }
        if matches!(self.recent[1], Token::Word(before) if declares_a_value(before)) {
            self.values.insert(word);
        }
        if matches!(word, "import" | "export") {
            let next = self.text[self.at..].trim_start().bytes().next();
            self.is_module |= word == "export" || !matches!(next, Some(b'(' | b'.'));
        }
    }

    fn block(&mut self, is_nested: bool) {
        while !self.is_broken
            && let Some(byte) = self.byte()
        {
            if byte.is_ascii_whitespace() {
                self.at += 1;
            } else if matches!(byte, b'"' | b'\'' | b'`') {
                self.skip_opaque(byte);
                self.names_a_block = false;
                self.push(Token::Text);
            } else if byte == b'{' {
                self.open();
            } else if byte == b'}' && is_nested {
                self.at += 1;
                return;
            } else if is_word(byte) {
                self.word(is_nested);
            } else if byte != b'/' || !self.drop_comment() {
                self.at += 1;
                self.names_a_block &= byte == b'.';
                self.push(Token::Mark(byte));
            }
        }
        self.is_broken |= is_nested;
    }
}

pub fn outline_of(text: &str) -> Option<String> {
    let mut outliner = Outliner::new(text);
    outliner.block(false);
    if !outliner.is_module || outliner.is_broken {
        return None;
    }
    let Outliner {
        copied,
        mut outline,
        ..
    } = outliner;
    outline.push_str(&text[copied..]);
    Some(outline)
}

#[cfg(test)]
mod tests {
    use super::outline_of;

    #[test]
    fn empties_member_bodies_and_keeps_names() {
        let cases = [
            (
                "export interface A { a: { b: 1 }; c: '}' }",
                "export interface A {}",
            ),
            (
                "export type A = { a: 1 } | B<{ c: `x${{ x: 1 }}}` }>;",
                "export type A = {} | B<{}>;",
            ),
            (
                "import X, { a } from 'x'; export { a, X as b };",
                "import X, { a } from 'x'; export { a, X as b };",
            ),
            (
                "export type { A } from 'x' with { 'a': 'b' };",
                "export type { A } from 'x' with { 'a': 'b' };",
            ),
            (
                "export declare namespace A.B { interface C { d: 1 } } interface D { e: 1 }",
                "export declare namespace A.B { interface C {} } interface D {}",
            ),
            (
                "declare module 'x' { interface A { b: 1 } } export {};",
                "declare module 'x' { interface A { b: 1 } } export {};",
            ),
            (
                "declare global { interface A { b: 1 } } export {};",
                "declare global { interface A { b: 1 } } export {};",
            ),
            (
                "export declare enum A { B = 'b' }",
                "export declare enum A { B = 'b' }",
            ),
            (
                "export declare const { a, b }: { a: 1; b: 2 };",
                "export declare const { a, b }: {};",
            ),
            (
                "export interface A { a: import('x').B; b: typeof import ('y', { with: { c: 'd' } }); importer('e'): 1; import(f: 2): 3 }",
                "export interface A {_:import('x');_:import ('y', { with: { c: 'd' } });}",
            ),
            (
                "export interface module { a: 1 }",
                "export interface module {}",
            ),
            (
                "export type A = { a: import('x').B; b: import('x').C } | { c: import('x').D };",
                "export type A = {_:import('x');} | {};",
            ),
            (
                "declare const a: 1; type b = 2; declare namespace C { export { b, a as c }; } declare namespace D { export { b } } export {};",
                "declare const a: 1; type b = 2; declare namespace C {0; export { b, a as c }; } declare namespace D { export { b } } export {};",
            ),
            (
                "declare const a: 1; declare namespace C { type a = 1; export { a }; } export {};",
                "declare const a: 1; declare namespace C { type a = 1; export { a }; } export {};",
            ),
            (
                "/// <reference types='x' />\n/** a */ export /* b */ type A = B // c\n/** d\n */export type C = D;",
                "/// <reference types='x' />\n/** a */ export   type A = B  \n\nexport type C = D;",
            ),
            (
                "export declare const a: { /* } */ b: 1 // }\n };",
                "export declare const a: {};",
            ),
            (
                "\u{feff}export interface A { a: '日本語' }",
                "\u{feff}export interface A {}",
            ),
        ];
        for (text, expected) in cases {
            assert_eq!(outline_of(text).as_deref(), Some(expected), "{text}");
        }
    }

    #[test]
    fn leaves_scripts_and_broken_files_alone() {
        let cases = [
            "interface A { b: 1 }",
            "type A = import('x').B;",
            "export interface A { b: 1",
            "export namespace A {",
        ];
        for text in cases {
            assert_eq!(outline_of(text), None, "{text}");
        }
    }
}
