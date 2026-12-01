//! `extractProse`: a port of the TypeScript extractor that runs on UTF-16 code
//! units, so its ranges are the same offsets JavaScript uses.
//!
//! The parse is resumable. At each line start in the top-level text the parser
//! records a checkpoint: the items so far, and the furthest offset it has read
//! (its horizon). After an edit, parsing resumes from the last checkpoint whose
//! horizon is before the edit, and stops as soon as it reaches a line start
//! after the edit where the old parse also had a checkpoint. The rest of the old
//! items are then reused, shifted by the edit's length.

use crate::macros::{Kind, Signatures};
use crate::mask::{Block, scan};
use crate::scan::{Group, scan_balanced, skip_space};
use crate::unicode::{eq_ascii, index_of, is_space, is_word, trim};
use std::rc::Rc;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Role {
    Text = 0,
    Headers = 1,
    Captions = 2,
    Uncounted = 3,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Item {
    Prose { from: usize, to: usize, role: Role, preamble: bool },
    Section { from: usize, level: u8, line: usize, title: Vec<u16> },
    Heading { from: usize },
    Include { from: usize, target: Vec<u16> },
    Document { from: usize, open: bool },
}

impl Item {
    fn shift(&mut self, delta: isize, lines: isize) {
        let add = |value: &mut usize, by: isize| *value = value.wrapping_add_signed(by);
        match self {
            Item::Prose { from, to, .. } => {
                add(from, delta);
                add(to, delta);
            }
            Item::Section { from, line, .. } => {
                add(from, delta);
                add(line, lines);
            }
            Item::Heading { from } | Item::Include { from, .. } | Item::Document { from, .. } => {
                add(from, delta)
            }
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct Checkpoint {
    index: usize,
    items: usize,
    horizon: usize,
}

/// More nested groups than this make extraction fail, as the TypeScript
/// version ran out of stack.
pub const MAX_DEPTH: usize = 4096;

#[derive(Debug)]
pub struct TooDeep;

const SECTION_LEVELS: [&str; 7] =
    ["part", "chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph"];

/// `name` followed by an optional `*`.
fn starred(environment: &[u16], names: &[&str]) -> bool {
    let base = match environment.last() {
        Some(&c) if c == b'*' as u16 => &environment[..environment.len() - 1],
        _ => environment,
    };
    names.iter().any(|name| eq_ascii(base, name))
}

const MATH_ENVIRONMENTS: [&str; 12] = [
    "equation", "align", "alignat", "flalign", "gather", "multline", "eqnarray", "displaymath",
    "math", "split", "dmath", "dgroup",
];
const IGNORED_ENVIRONMENTS: [&str; 10] = [
    "verbatim", "Verbatim", "lstlisting", "minted", "comment", "tikzpicture", "pgfpicture",
    "picture", "filecontents", "thebibliography",
];
const UNCOUNTED_BODIES: [&str; 14] = [
    "figure", "table", "wrapfigure", "wraptable", "sidewaysfigure", "sidewaystable", "tabular",
    "tabularx", "tabulary", "array", "longtable", "tabu", "supertabular", "xtabular",
];

fn environment_arguments(environment: &[u16]) -> usize {
    if eq_ascii(environment, "minipage") || eq_ascii(environment, "multicols") { 1 } else { 0 }
}

fn body_arguments(environment: &[u16]) -> usize {
    const TABLE: [(&str, usize); 10] = [
        ("tabular", 1),
        ("tabular*", 2),
        ("tabularx", 2),
        ("tabulary", 2),
        ("array", 1),
        ("longtable", 1),
        ("supertabular", 1),
        ("xtabular", 1),
        ("wrapfigure", 2),
        ("wraptable", 2),
    ];
    TABLE.iter().find(|(name, _)| eq_ascii(environment, name)).map_or(0, |&(_, n)| n)
}

fn is_caption_macro(name: &[u16]) -> bool {
    ["caption", "footnote", "footnotetext", "marginpar"].iter().any(|m| eq_ascii(name, m))
}

/// `/^(?:[a-z]*cite[a-z]*|nocite)$/i`.
fn is_cite_macro(name: &[u16]) -> bool {
    if !name.iter().all(|&c| c < 0x80 && (c as u8).is_ascii_alphabetic()) {
        return false;
    }
    name.windows(4).any(|w| {
        w.iter().zip(b"cite").all(|(&c, &p)| (c as u8).to_ascii_lowercase() == p)
    })
}

fn is_accent(c: u32) -> bool {
    matches!(c, 0x27 | 0x22 | 0x60 | 0x5E | 0x7E | 0x3D | 0x2E)
}

/// No character: reading past the end, like `source[index] ?? ""`.
const NONE: u32 = u32::MAX;

const fn ch(c: u8) -> u32 {
    c as u32
}

struct Parser<'a> {
    source: &'a [u16],
    signatures: &'a Signatures,
    line_starts: &'a [usize],
    /// Items before the ones this parse adds.
    base: usize,
    items: Vec<Item>,
    checkpoints: Vec<Checkpoint>,
    horizon: usize,
    depth: usize,
    failed: bool,
    in_word: bool,
    word_role: Role,
    word_start: usize,
    word_end: usize,
    preamble: bool,
    /// When resuming after an edit: the old parse to converge with.
    old: Option<Old<'a>>,
    converged: Option<usize>,
}

/// The previous parse, for finding where a re-parse can stop.
struct Old<'a> {
    checkpoints: &'a [Checkpoint],
    /// Where unchanged text starts in the new source.
    stable: usize,
    delta: isize,
}

impl<'a> Parser<'a> {
    #[inline(always)]
    fn read(&mut self, index: usize) {
        if index > self.horizon {
            self.horizon = index;
        }
    }

    #[inline(always)]
    fn at(&mut self, index: usize) -> u32 {
        self.read(index);
        match self.source.get(index) {
            Some(&c) => c as u32,
            None => NONE,
        }
    }

    fn skip_space(&mut self, index: usize) -> usize {
        let next = skip_space(self.source, index);
        self.read(next);
        next
    }

    fn group(&mut self, start: usize, open: u8, close: u8) -> Option<Group> {
        let group = scan_balanced(self.source, start, open as u16, close as u16, true);
        match group {
            Some(g) => self.read(g.end),
            None => self.read(start),
        }
        group
    }

    fn index_of(&mut self, needle: &[u16], from: usize) -> Option<usize> {
        let found = index_of(self.source, needle, from);
        self.read(found.map_or(self.source.len(), |i| i + needle.len()));
        found
    }

    fn skip_to(&mut self, index: usize, end: &[u16]) -> usize {
        match self.index_of(end, index) {
            None => self.source.len(),
            Some(found) => found + end.len(),
        }
    }

    fn line_at(&self, offset: usize) -> usize {
        self.line_starts.partition_point(|&start| start <= offset)
    }

    fn end_word(&mut self) {
        if !self.in_word {
            return;
        }
        self.in_word = false;
        self.items.push(Item::Prose {
            from: self.word_start,
            to: self.word_end,
            role: self.word_role,
            preamble: self.preamble,
        });
    }

    #[inline(always)]
    fn letter(&mut self, role: Role, from: usize, to: usize) {
        if !self.in_word {
            self.word_role = role;
            self.word_start = from;
        }
        self.word_end = to;
        self.in_word = true;
    }

    fn skip_optional(&mut self, index: usize) -> usize {
        let mut next = self.skip_space(index);
        while self.at(next) == ch(b'[') {
            let end = self.group(next, b'[', b']').map_or(next + 1, |g| g.end);
            next = self.skip_space(end);
        }
        next
    }

    fn skip_arguments(&mut self, index: usize, count: usize) -> usize {
        let mut next = self.skip_optional(index);
        for _ in 0..count {
            let Some(value) = self.group(next, b'{', b'}') else { break };
            next = self.skip_optional(value.end);
        }
        next
    }

    fn skip_signature(&mut self, index: usize, kinds: &[Kind], role: Role, end: usize) -> usize {
        let mut last = kinds.len();
        while last > 0 && kinds[last - 1] == Kind::Prose {
            last -= 1;
        }
        let mut next = self.skip_optional(index);
        for &kind in &kinds[..last] {
            if kind == Kind::Prose {
                if self.at(next) != ch(b'{') {
                    break;
                }
                let after = self.run(next + 1, role, true, end);
                next = self.skip_optional(after);
                continue;
            }
            let Some(value) = self.group(next, b'{', b'}') else { break };
            next = self.skip_optional(value.end);
        }
        next
    }

    fn skip_inline_math(&mut self, mut index: usize) -> usize {
        while index < self.source.len() {
            let c = self.source[index];
            if c == b'\\' as u16 {
                index += 1;
            } else if c == b'$' as u16 {
                self.read(index);
                return index + 1;
            }
            index += 1;
        }
        self.read(self.source.len());
        self.source.len()
    }

    /// Records a checkpoint at a line start in the top-level text, and stops
    /// the parse if the old one had a checkpoint at the same place.
    fn checkpoint(&mut self, index: usize) -> bool {
        self.checkpoints.push(Checkpoint { index, items: self.base + self.items.len(), horizon: self.horizon });
        if let Some(old) = &self.old {
            if index >= old.stable {
                let old_index = index.wrapping_add_signed(-old.delta);
                if let Ok(found) = old.checkpoints.binary_search_by_key(&old_index, |c| c.index) {
                    self.converged = Some(found);
                    return true;
                }
            }
        }
        false
    }

    /// Parses from `start` as `role`; returns after the matching `}` if nested.
    fn run(&mut self, start: usize, role: Role, nested: bool, end: usize) -> usize {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            self.failed = true;
        }
        let top = self.depth == 1;
        let mut index = start;
        while index < end && !self.failed {
            let c = self.at(index);
            if c != NONE && is_word(c as u16) {
                self.letter(role, index, index + 1);
                index += 1;
                continue;
            }
            if self.in_word
                && matches!(c, 0x27 | 0x2019 | 0x2E | 0x2D)
                && matches!(self.at(index + 1), n if n != NONE && is_word(n as u16))
            {
                index += 1;
                continue;
            }
            if c == ch(b'{') {
                index = self.run(index + 1, role, true, end);
                continue;
            }
            if c == ch(b'}') {
                if nested {
                    self.depth -= 1;
                    return index + 1;
                }
                self.end_word();
                index += 1;
                continue;
            }
            if c == ch(b'$') {
                self.end_word();
                index = if self.at(index + 1) == ch(b'$') {
                    self.skip_to(index + 2, &[b'$' as u16, b'$' as u16])
                } else {
                    self.skip_inline_math(index + 1)
                };
                continue;
            }
            if c != ch(b'\\') {
                self.end_word();
                index += 1;
                if top && c == ch(b'\n') && self.checkpoint(index) {
                    self.depth -= 1;
                    return index;
                }
                continue;
            }
            let next = self.at(index + 1);
            if is_accent(next) {
                // \'e and \"{o} are part of the surrounding word.
                let after = self.at(index + 2);
                if after == ch(b'{') || (after != NONE && is_word(after as u16)) {
                    let from = index;
                    index = if after == ch(b'{') {
                        self.group(index + 2, b'{', b'}').map_or(end, |g| g.end)
                    } else {
                        index + 3
                    };
                    self.letter(role, from, index);
                    continue;
                }
            }
            self.end_word();
            if next == ch(b'(') {
                index = self.skip_to(index + 2, &[b'\\' as u16, b')' as u16]);
                continue;
            }
            if next == ch(b'[') {
                index = self.skip_to(index + 2, &[b'\\' as u16, b']' as u16]);
                continue;
            }
            // /^[a-zA-Z@]+/ on the next 39 characters.
            let name_start = index + 1;
            let limit = (index + 40).min(self.source.len());
            let mut name_end = name_start;
            while name_end < limit {
                let c = self.source[name_end];
                if c < 0x80 && ((c as u8).is_ascii_alphabetic() || c == b'@' as u16) {
                    name_end += 1;
                } else {
                    break;
                }
            }
            self.read(name_end);
            if name_end == name_start {
                // Skip \\[2pt] spacing along with the line break.
                index = if next == ch(b'\\') { self.skip_optional(index + 2) } else { index + 2 };
                continue;
            }
            let at = index;
            index = name_end;
            if self.at(index) == ch(b'*') {
                index += 1;
            }
            index = self.command(name_start, name_end, at, index, role, end);
        }
        self.end_word();
        self.depth -= 1;
        index
    }

    /// Parses one argument as a different role, keeping words from spanning it.
    fn nested_run(&mut self, start: usize, role: Role, end: usize) -> usize {
        let after = self.run(start, role, true, end);
        self.end_word();
        after
    }

    /// Handles the command named `source[name_start..name_end]` at `at`, whose
    /// arguments start at `index`.
    fn command(
        &mut self,
        name_start: usize,
        name_end: usize,
        at: usize,
        index: usize,
        role: Role,
        end: usize,
    ) -> usize {
        let source = self.source;
        let name = &source[name_start..name_end];
        let is_begin = eq_ascii(name, "begin");
        if is_begin || eq_ascii(name, "end") {
            let start = self.skip_space(index);
            let Some(value) = self.group(start, b'{', b'}') else { return index };
            let environment = trim(&source[value.text_start..value.text_end]);
            if eq_ascii(environment, "document") {
                self.items.push(Item::Document { from: at, open: is_begin });
                return value.end;
            }
            if !is_begin {
                return value.end;
            }
            if starred(environment, &MATH_ENVIRONMENTS)
                || starred(environment, &IGNORED_ENVIRONMENTS)
            {
                let close = end_tag(environment);
                return self.skip_to(value.end, &close);
            }
            if starred(environment, &UNCOUNTED_BODIES) {
                let close = self.index_of(&end_tag(environment), value.end);
                let body_end = close.map_or(end, |close| close.min(end));
                let start = self.skip_arguments(value.end, body_arguments(environment));
                self.run(start, Role::Uncounted, false, body_end);
                return body_end;
            }
            // texcount counts the abstract's implicit heading as one header word.
            if eq_ascii(environment, "abstract") {
                self.items.push(Item::Heading { from: at });
            }
            return self.skip_arguments(value.end, environment_arguments(environment));
        }
        if let Some(level) = SECTION_LEVELS.iter().position(|level| eq_ascii(name, level)) {
            let start = self.skip_space(index);
            let short = self.group(start, b'[', b']');
            let start = self.skip_space(short.map_or(index, |g| g.end));
            let Some(title) = self.group(start, b'{', b'}') else { return index };
            let text = match short {
                Some(g) => &source[g.text_start..g.text_end],
                None => &source[title.text_start..title.text_end],
            };
            let mut title_text = clean_title(text);
            if title_text.is_empty() {
                title_text = name.to_vec();
            }
            let line = self.line_at(index);
            self.items.push(Item::Section { from: at, level: level as u8, line, title: title_text });
            let role = if role == Role::Uncounted { role } else { Role::Headers };
            return self.nested_run(start + 1, role, end);
        }
        let is_input = eq_ascii(name, "input");
        if is_input || eq_ascii(name, "include") || eq_ascii(name, "subfile") {
            let start = self.skip_space(index);
            let value = self.group(start, b'{', b'}');
            let target: Option<&[u16]> = match value {
                Some(g) => Some(&source[g.text_start..g.text_end]),
                None if is_input => {
                    // /^[^\s%{}\\]+/
                    let mut stop = start;
                    while stop < source.len() {
                        let c = source[stop];
                        if is_space(c) || matches!(c, 0x25 | 0x7B | 0x7D | 0x5C) {
                            break;
                        }
                        stop += 1;
                    }
                    self.read(stop);
                    (stop > start).then(|| &source[start..stop])
                }
                None => None,
            };
            if let Some(target) = target {
                let trimmed = trim(target);
                if !trimmed.is_empty() {
                    self.items.push(Item::Include { from: at, target: trimmed.to_vec() });
                }
            }
            return match value {
                Some(g) => g.end,
                None => start + target.map_or(0, <[u16]>::len),
            };
        }
        if is_caption_macro(name) {
            let start = self.skip_optional(index);
            if self.at(start) != ch(b'{') {
                return start;
            }
            return self.nested_run(start + 1, Role::Captions, end);
        }
        if eq_ascii(name, "title") {
            let start = self.skip_optional(index);
            if self.at(start) != ch(b'{') {
                return start;
            }
            self.preamble = true;
            let after = self.nested_run(start + 1, Role::Headers, end);
            self.preamble = false;
            return after;
        }
        if is_cite_macro(name) {
            return self.skip_arguments(index, 1);
        }
        if eq_ascii(name, "def") {
            return match self.index_of(&[b'{' as u16], index) {
                None => end,
                Some(body) => self.group(body, b'{', b'}').map_or(end, |g| g.end),
            };
        }
        if let Some(kinds) = self.signatures.get(name) {
            return self.skip_signature(index, kinds, role, end);
        }
        // Unknown macros: drop the name and read their arguments as prose.
        index
    }
}

fn end_tag(environment: &[u16]) -> Vec<u16> {
    let mut tag: Vec<u16> = "\\end{".encode_utf16().collect();
    tag.extend_from_slice(environment);
    tag.push(b'}' as u16);
    tag
}

/// `.replace(/\\[a-zA-Z]+\*?\s*/g, "").replace(/[{}$]/g, "").replace(/\s+/g, " ").trim()`
fn clean_title(text: &[u16]) -> Vec<u16> {
    let mut stripped = Vec::with_capacity(text.len());
    let mut i = 0;
    while i < text.len() {
        let c = text[i];
        if c == b'\\' as u16 {
            let mut j = i + 1;
            while j < text.len() && text[j] < 0x80 && (text[j] as u8).is_ascii_alphabetic() {
                j += 1;
            }
            if j > i + 1 {
                if j < text.len() && text[j] == b'*' as u16 {
                    j += 1;
                }
                while j < text.len() && is_space(text[j]) {
                    j += 1;
                }
                i = j;
                continue;
            }
        }
        stripped.push(c);
        i += 1;
    }
    let mut out = Vec::with_capacity(stripped.len());
    let mut space = false;
    for c in stripped {
        if matches!(c, 0x7B | 0x7D | 0x24) {
            continue;
        }
        if is_space(c) {
            space = true;
            continue;
        }
        if space && !out.is_empty() {
            out.push(b' ' as u16);
        }
        space = false;
        out.push(c);
    }
    out
}

/// One file's text and its parse, which `set_text` keeps current.
pub struct Document {
    text: Vec<u16>,
    masked: Vec<u16>,
    blocks: Vec<Block>,
    line_starts: Vec<usize>,
    items: Vec<Item>,
    checkpoints: Vec<Checkpoint>,
    signatures: Rc<Signatures>,
    /// How much of the last update was parsed again, for tests and benchmarks.
    pub reparsed: usize,
}

fn common_prefix(a: &[u16], b: &[u16]) -> usize {
    let n = a.len().min(b.len());
    let mut i = 0;
    while i + 16 <= n && a[i..i + 16] == b[i..i + 16] {
        i += 16;
    }
    while i < n && a[i] == b[i] {
        i += 1;
    }
    i
}

fn common_suffix(a: &[u16], b: &[u16], limit: usize) -> usize {
    let (la, lb) = (a.len(), b.len());
    let mut i = 0;
    while i + 16 <= limit && a[la - i - 16..la - i] == b[lb - i - 16..lb - i] {
        i += 16;
    }
    while i < limit && a[la - 1 - i] == b[lb - 1 - i] {
        i += 1;
    }
    i
}

/// Adds `delta` to an offset.
#[inline]
fn shift(value: usize, delta: isize) -> usize {
    value.wrapping_add_signed(delta)
}

impl Document {
    pub fn new(text: Vec<u16>, signatures: Rc<Signatures>) -> Result<Document, TooDeep> {
        let mut masked = text.clone();
        let mut blocks = Vec::new();
        scan(&text, &mut masked, 0, &mut blocks, |_| false);
        let mut line_starts = vec![0];
        line_starts.extend(
            text.iter().enumerate().filter(|&(_, &c)| c == b'\n' as u16).map(|(i, _)| i + 1),
        );
        let mut document = Document {
            text,
            masked,
            blocks,
            line_starts,
            items: Vec::new(),
            checkpoints: Vec::new(),
            signatures,
            reparsed: 0,
        };
        document.parse(0, 0, None)?;
        Ok(document)
    }

    pub fn text(&self) -> &[u16] {
        &self.text
    }

    pub fn masked(&self) -> &[u16] {
        &self.masked
    }

    pub fn checkpoints(&self) -> impl Iterator<Item = [usize; 3]> + '_ {
        self.checkpoints.iter().map(|c| [c.index, c.items, c.horizon])
    }

    pub fn items(&self) -> &[Item] {
        &self.items
    }

    /// Replaces the text, masking and parsing again only what the change can
    /// affect.
    pub fn set_text(&mut self, text: Vec<u16>) -> Result<(), TooDeep> {
        let (old_len, new_len) = (self.text.len(), text.len());
        let old_lines = self.line_starts.len();
        let prefix = common_prefix(&self.text, &text);
        if prefix == old_len && prefix == new_len {
            self.reparsed = 0;
            return Ok(());
        }
        let suffix = common_suffix(&self.text, &text, old_len.min(new_len) - prefix);
        let delta = new_len as isize - old_len as isize;
        // Unchanged text: [0, prefix) and, in the new text, [stable, new_len).
        let stable = new_len - suffix;

        // Mask again from the start of the edited line, or from the verbatim
        // block that line is in, until a line start in the unchanged text
        // where the old mask was outside a block too.
        let line = self.line_starts[self.line_starts.partition_point(|&s| s <= prefix) - 1];
        let first_block = self.blocks.partition_point(|&(_, end)| end < line);
        let resume = match self.blocks.get(first_block) {
            Some(&(begin, _)) if begin < line => begin,
            _ => line,
        };
        let mut masked = std::mem::take(&mut self.masked);
        let old_blocks = std::mem::take(&mut self.blocks);
        let mut blocks = old_blocks[..first_block].to_vec();
        // The new mask, built in place: the old one up to `resume`, the edited
        // text after it.
        let old_tail = masked.split_off(resume);
        masked.extend_from_slice(&text[resume..]);
        let inside_old_block = |old: usize| {
            let i = old_blocks.partition_point(|&(_, end)| end < old);
            matches!(old_blocks.get(i), Some(&(begin, end)) if begin < old && old <= end && old != end)
        };
        let stop = scan(&text, &mut masked, resume, &mut blocks, |index| {
            // The line break before `index` is unchanged too, so the old text had a
            // line start there.
            index > stable && !inside_old_block(shift(index, -delta))
        });
        if stop < new_len {
            // The old mask holds from here on.
            let old_stop = shift(stop, -delta) - resume;
            masked.truncate(stop);
            masked.extend_from_slice(&old_tail[old_stop..]);
            let from = old_blocks.partition_point(|&(begin, _)| begin < shift(stop, -delta));
            blocks.extend(old_blocks[from..].iter().map(|&(b, e)| (shift(b, delta), shift(e, delta))));
        }
        self.masked = masked;
        self.blocks = blocks;

        // Line starts: unchanged up to `prefix`, recounted in the edit, shifted
        // after it.
        let keep = self.line_starts.partition_point(|&s| s <= prefix);
        let tail_from = self.line_starts.partition_point(|&s| s <= old_len - suffix);
        let tail: Vec<usize> =
            self.line_starts[tail_from..].iter().map(|&s| shift(s, delta)).collect();
        self.line_starts.truncate(keep);
        self.line_starts.extend(
            text[prefix..stable]
                .iter()
                .enumerate()
                .filter(|&(_, &c)| c == b'\n' as u16)
                .map(|(i, _)| prefix + i + 1),
        );
        self.line_starts.extend(tail);
        self.text = text;
        let lines = self.line_starts.len() as isize - old_lines as isize;

        // Parse again from the last checkpoint that read only unchanged
        // masked text.
        let unchanged = prefix.min(stop.min(resume + common_prefix(&self.masked[resume..], &old_tail)));
        let keep = self.checkpoints.partition_point(|c| c.horizon < unchanged);
        self.parse(keep, delta, Some((stop.max(stable), lines)))
    }

    /// Parses from checkpoint `keep` (0: the start). After an edit, `old` is
    /// where unchanged text starts and the change in line count: the parse
    /// stops at a checkpoint there that the old parse also had.
    fn parse(&mut self, keep: usize, delta: isize, old: Option<(usize, isize)>) -> Result<(), TooDeep> {
        let (start, base, horizon) = match keep.checked_sub(1).map(|i| self.checkpoints[i]) {
            Some(c) => (c.index, c.items, c.horizon),
            None => (0, 0, 0),
        };
        let mut parser = Parser {
            source: &self.masked,
            signatures: &self.signatures,
            line_starts: &self.line_starts,
            base,
            items: Vec::new(),
            checkpoints: Vec::new(),
            horizon,
            depth: 0,
            failed: false,
            in_word: false,
            word_role: Role::Text,
            word_start: 0,
            word_end: 0,
            preamble: false,
            old: old.map(|(stable, _)| Old { checkpoints: &self.checkpoints[keep..], stable, delta }),
            converged: None,
        };
        let stop = parser.run(start, Role::Text, false, self.masked.len());
        if parser.failed {
            return Err(TooDeep);
        }
        let Parser { items, checkpoints, converged, horizon, .. } = parser;
        self.reparsed = stop.saturating_sub(start);
        let Some(found) = converged else {
            self.items.truncate(base);
            self.items.extend(items);
            self.checkpoints.truncate(keep);
            self.checkpoints.extend(checkpoints);
            return Ok(());
        };
        // Reuse the old parse after the checkpoint it converged at.
        let lines = old.map_or(0, |(_, lines)| lines);
        let at = self.checkpoints[keep + found];
        let added = items.len();
        self.items.splice(base..at.items, items);
        for item in &mut self.items[base + added..] {
            item.shift(delta, lines);
        }
        let offset = (base + added) as isize - at.items as isize;
        let count = checkpoints.len();
        self.checkpoints.splice(keep..=keep + found, checkpoints);
        for c in &mut self.checkpoints[keep + count..] {
            c.index = shift(c.index, delta);
            c.items = shift(c.items, offset);
            // The new parse may have read further than the old one had by
            // here, such as an unclosed group that now runs to the end.
            c.horizon = shift(c.horizon, delta).max(horizon);
        }
        Ok(())
    }
}

/// Extracts the prose of `text` in one go.
pub fn extract(text: &[u16], signatures: Rc<Signatures>) -> Result<Vec<Item>, TooDeep> {
    Ok(Document::new(text.to_vec(), signatures)?.items)
}
