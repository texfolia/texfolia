//! `maskLatexSource`: blanks out comments and verbatim material with spaces,
//! keeping every offset and line break.
//!
//! This is a hand-written version of the global regular expression
//! ```text
//! \\verb\*?(?<d>[^\w\s])[^\n]*?\k<d>
//! | \\begin\{(?<l>verbatim\*?|lstlisting|minted|Verbatim)\}[\s\S]*?(?=\\end\{\k<l>\}|$)
//! | \\[\\%]
//! | %[^\r\n]*
//! ```
//! which runs on UTF-16 code units (it has no `u` flag).

use crate::unicode::{is_space, starts_with};

const BACKSLASH: u16 = b'\\' as u16;
const PERCENT: u16 = b'%' as u16;
const SPACE: u16 = b' ' as u16;
const LF: u16 = b'\n' as u16;
const CR: u16 = b'\r' as u16;

/// Replaces everything but line breaks in `range` with spaces.
fn blank(out: &mut [u16], start: usize, end: usize) {
    for c in &mut out[start..end] {
        if *c != LF && *c != CR {
            *c = SPACE;
        }
    }
}

/// `[^\w\s]` on one code unit.
fn is_delimiter(c: u16) -> bool {
    let word = (c as u8 as u16 == c)
        && (c.is_ascii_alphanumeric_u16() || c == b'_' as u16);
    !word && !is_space(c)
}

trait AsciiU16 {
    fn is_ascii_alphanumeric_u16(self) -> bool;
}
impl AsciiU16 for u16 {
    #[inline]
    fn is_ascii_alphanumeric_u16(self) -> bool {
        self < 0x80 && (self as u8).is_ascii_alphanumeric()
    }
}

/// The end of a `\verb` match starting at `index` (which holds `\verb`), with
/// the delimiter at `delimiter`.
fn verb_end(source: &[u16], delimiter: usize) -> Option<usize> {
    let d = *source.get(delimiter)?;
    if !is_delimiter(d) {
        return None;
    }
    let mut i = delimiter + 1;
    while i < source.len() {
        let c = source[i];
        if c == d {
            return Some(i + 1);
        }
        if c == LF {
            return None;
        }
        i += 1;
    }
    None
}

const LITERALS: [&[u8]; 5] = [b"verbatim*", b"verbatim", b"lstlisting", b"minted", b"Verbatim"];

/// A verbatim environment the mask blanked: from its `\begin` to where its
/// `\end` starts (or the end of the text).
pub type Block = (usize, usize);

/// Masks `text` into `out`, which must have the same length.
pub fn mask_into(text: &[u16], out: &mut Vec<u16>) {
    out.clear();
    out.extend_from_slice(text);
    scan(text, out, 0, &mut Vec::new(), |_| false);
}

/// Masks `out` (a copy of `text`) from `index`, where the scan must be
/// between matches, recording verbatim blocks. Stops at the first line start
/// outside a block for which `stop` is true, and returns where it stopped.
pub fn scan(
    text: &[u16],
    out: &mut [u16],
    mut index: usize,
    blocks: &mut Vec<Block>,
    mut stop: impl FnMut(usize) -> bool,
) -> usize {
    let n = text.len();
    while index < n {
        let c = text[index];
        if c == LF {
            index += 1;
            if stop(index) {
                return index;
            }
            continue;
        }
        if c == PERCENT {
            let mut end = index + 1;
            while end < n && text[end] != LF && text[end] != CR {
                end += 1;
            }
            blank(out, index, end);
            index = end;
            continue;
        }
        if c != BACKSLASH {
            index += 1;
            continue;
        }
        // \verb, preferring a starred form, as the greedy `\*?` does.
        if starts_with(text, index + 1, b"verb") {
            let after = index + 5;
            let end = if text.get(after) == Some(&(b'*' as u16)) {
                verb_end(text, after + 1).or_else(|| verb_end(text, after))
            } else {
                verb_end(text, after)
            };
            if let Some(end) = end {
                blank(out, index, end);
                index = end;
                continue;
            }
        }
        if starts_with(text, index + 1, b"begin{") {
            let name = index + 7;
            let literal = LITERALS.iter().find(|literal| {
                starts_with(text, name, literal)
                    && text.get(name + literal.len()) == Some(&(b'}' as u16))
            });
            if let Some(literal) = literal {
                let body = name + literal.len() + 1;
                let end = find_end(text, body, literal).unwrap_or(n);
                blank(out, body, end);
                blocks.push((index, end));
                index = end;
                continue;
            }
        }
        match text.get(index + 1) {
            Some(&next) if next == BACKSLASH || next == PERCENT => index += 2,
            _ => index += 1,
        }
    }
    n
}

/// The first `\end{literal}` at or after `from`.
fn find_end(text: &[u16], from: usize, literal: &[u8]) -> Option<usize> {
    let mut index = from;
    while index < text.len() {
        let offset = text[index..].iter().position(|&c| c == BACKSLASH)?;
        index += offset;
        if starts_with(text, index + 1, b"end{")
            && starts_with(text, index + 5, literal)
            && text.get(index + 5 + literal.len()) == Some(&(b'}' as u16))
        {
            return Some(index);
        }
        index += 1;
    }
    None
}

pub fn mask(text: &[u16]) -> Vec<u16> {
    let mut out = Vec::with_capacity(text.len());
    mask_into(text, &mut out);
    out
}
