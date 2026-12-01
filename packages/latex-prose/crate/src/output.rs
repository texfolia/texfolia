//! What a parse reports: items, check-mode words and word-count events.

use crate::accents::decode_into;
use crate::extract::{Item, Role};
use crate::unicode::{code_point, index_of, is_space, starts_with};

/// Where check mode keeps words: the document body, if there is one.
pub fn body(source: &[u16]) -> (usize, usize) {
    // /\\begin\s*\{document\}/
    let mut from = 0;
    let begin: Vec<u16> = "\\begin".encode_utf16().collect();
    while let Some(at) = index_of(source, &begin, from) {
        let mut i = at + begin.len();
        while i < source.len() && is_space(source[i]) {
            i += 1;
        }
        if starts_with(source, i, b"{document}") {
            let start = i + 10;
            let end: Vec<u16> = "\\end{document}".encode_utf16().collect();
            let end = index_of(source, &end, start).unwrap_or(source.len());
            return (start, end);
        }
        from = at + 1;
    }
    (0, source.len())
}

/// `/(?:\\[^a-zA-Z]\s*(?:\{[^{}]*\})?|[^.{}-])+/gu` over `text[from..to]`:
/// the parts of a word that check mode reports, split on hyphens, dots and
/// braces but not within accent commands.
pub fn word_parts(text: &[u16], from: usize, to: usize, mut part: impl FnMut(usize, usize)) {
    let word = &text[from..to];
    let n = word.len();
    let mut index = 0;
    let breaks = |c: u32| matches!(c, 0x2E | 0x7B | 0x7D | 0x2D);
    // One iteration of the group at `i`, or None.
    let step = |i: usize| -> Option<usize> {
        let (c, len) = code_point(word, i);
        if c == b'\\' as u32 && i + 1 < n {
            let (next, next_len) = code_point(word, i + 1);
            if !(next < 0x80 && (next as u8).is_ascii_alphabetic()) {
                let mut j = i + 1 + next_len;
                while j < n && is_space(word[j]) {
                    j += 1;
                }
                if j < n && word[j] == b'{' as u16 {
                    let mut k = j + 1;
                    while k < n && word[k] != b'{' as u16 && word[k] != b'}' as u16 {
                        k += 1;
                    }
                    if k < n && word[k] == b'}' as u16 {
                        j = k + 1;
                    }
                }
                return Some(j);
            }
        }
        (!breaks(c)).then_some(i + len)
    };
    while index < n {
        match step(index) {
            None => index += 1,
            Some(mut end) => {
                let start = index;
                while end < n {
                    match step(end) {
                        Some(next) => end = next,
                        None => break,
                    }
                }
                part(from + start, from + end);
                index = end;
            }
        }
    }
}

/// Calls `word` with each prose word's range and role as the mode reports it.
pub fn for_each_word(
    items: &[Item],
    text: &[u16],
    masked: &[u16],
    check: bool,
    mut word: impl FnMut(usize, usize, Role, bool),
) {
    if !check {
        for item in items {
            if let &Item::Prose { from, to, role, preamble } = item {
                word(from, to, role, preamble);
            }
        }
        return;
    }
    let (start, end) = body(masked);
    for item in items {
        if let &Item::Prose { from, to, role, preamble } = item {
            if !preamble && (from < start || to > end) {
                continue;
            }
            word_parts(text, from, to, |a, b| word(a, b, role, preamble));
        }
    }
}

/// Typed arrays for JavaScript: numbers, and the text of every string.
#[derive(Default)]
pub struct Output {
    pub numbers: Vec<u32>,
    pub strings: Vec<u16>,
}

impl Output {
    pub fn clear(&mut self) {
        self.numbers.clear();
        self.strings.clear();
    }

    fn string(&mut self, text: &[u16]) -> [u32; 2] {
        let start = self.strings.len() as u32;
        self.strings.extend_from_slice(text);
        [start, text.len() as u32]
    }

    /// Items as five numbers each: a tag, `from` and three more fields.
    ///
    /// - prose: `0 | role << 4 | preamble << 8`, from, to
    /// - section: `1 | level << 4`, from, line, title start, title length
    /// - heading: `2`, from
    /// - include: `3`, from, 0, target start, target length
    /// - document: `4 | open << 8`, from
    pub fn items(&mut self, items: &[Item], text: &[u16], masked: &[u16], check: bool) {
        self.clear();
        let mut words = Vec::new();
        let (start, end) = if check { body(masked) } else { (0, usize::MAX) };
        for item in items {
            match item {
                &Item::Prose { from, to, role, preamble } => {
                    let flags = (role as u32) << 4 | (preamble as u32) << 8;
                    if !check {
                        self.numbers.extend([flags, from as u32, to as u32, 0, 0]);
                        continue;
                    }
                    if !preamble && (from < start || to > end) {
                        continue;
                    }
                    words.clear();
                    word_parts(text, from, to, |a, b| words.push((a, b)));
                    for &(a, b) in &words {
                        self.numbers.extend([flags, a as u32, b as u32, 0, 0]);
                    }
                }
                Item::Section { from, level, line, title } => {
                    let [s, l] = self.string(title);
                    self.numbers.extend([1 | (*level as u32) << 4, *from as u32, *line as u32, s, l]);
                }
                Item::Heading { from } => self.numbers.extend([2, *from as u32, 0, 0, 0]),
                Item::Include { from, target } => {
                    let [s, l] = self.string(target);
                    self.numbers.extend([3, *from as u32, 0, s, l]);
                }
                Item::Document { from, open } => {
                    self.numbers.extend([4 | (*open as u32) << 8, *from as u32, 0, 0, 0])
                }
            }
        }
    }

    /// Words as `from, to, end` triples, where `end` is where the decoded word
    /// ends in `strings` (bit 31 set if it may need NFC normalization).
    pub fn words(&mut self, items: &[Item], text: &[u16], masked: &[u16], check: bool) {
        self.clear();
        let Output { numbers, strings } = self;
        for_each_word(items, text, masked, check, |from, to, _, _| {
            let start = strings.len();
            decode_into(&text[from..to], strings);
            let complex = strings[start..].iter().any(|&c| c >= 0x300);
            numbers.extend([from as u32, to as u32, strings.len() as u32 | (complex as u32) << 31]);
        });
    }

    /// `wordEvents`, five numbers each:
    ///
    /// - count: `0 | preamble << 8`, text, headers, captions
    /// - section: `1 | level << 4`, line, title start, title length
    /// - include: `2`, target start, target length
    /// - document: `3 | open << 8`
    pub fn word_events(&mut self, items: &[Item]) {
        self.clear();
        // Index of the last event, if it is a count.
        let mut count: Option<(usize, bool)> = None;
        for item in items {
            let (key, preamble) = match item {
                &Item::Prose { role, preamble, .. } => match role {
                    Role::Uncounted => continue,
                    role => (role as usize, preamble),
                },
                Item::Heading { .. } => (Role::Headers as usize, false),
                Item::Section { level, line, title, .. } => {
                    let [s, l] = self.string(title);
                    self.numbers.extend([1 | (*level as u32) << 4, *line as u32, s, l, 0]);
                    count = None;
                    continue;
                }
                Item::Include { target, .. } => {
                    let [s, l] = self.string(target);
                    self.numbers.extend([2, s, l, 0, 0]);
                    count = None;
                    continue;
                }
                Item::Document { open, .. } => {
                    self.numbers.extend([3 | (*open as u32) << 8, 0, 0, 0, 0]);
                    count = None;
                    continue;
                }
            };
            match count {
                Some((at, p)) if p == preamble => self.numbers[at + 1 + key] += 1,
                _ => {
                    let at = self.numbers.len();
                    self.numbers.extend([(preamble as u32) << 8, 0, 0, 0, 0]);
                    self.numbers[at + 1 + key] = 1;
                    count = Some((at, preamble));
                }
            }
        }
    }
}
