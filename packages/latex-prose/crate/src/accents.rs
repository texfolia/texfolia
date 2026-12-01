//! `decodeLatexWord`, without the final NFC normalization (the TypeScript
//! wrapper normalizes, so the small build needs no normalization tables).

use crate::unicode::{code_point, is_letter, is_space};

fn mark(c: u16) -> Option<u16> {
    Some(match c as u8 {
        _ if c > 0x7F => return None,
        b'\'' => 0x0301,
        b'`' => 0x0300,
        b'^' => 0x0302,
        b'"' => 0x0308,
        b'~' => 0x0303,
        b'=' => 0x0304,
        b'.' => 0x0307,
        _ => return None,
    })
}

fn skip_spaces(text: &[u16], mut index: usize) -> usize {
    while index < text.len() && is_space(text[index]) {
        index += 1;
    }
    index
}

/// Matches `\s*(?:\{\s*(\\[ij]|\p{L})\s*\}|(\p{L}))` at `index`, returning
/// the letter's range in `text` and the end of the match.
fn accented(text: &[u16], index: usize) -> Option<(usize, usize, usize)> {
    let at = skip_spaces(text, index);
    let &c = text.get(at)?;
    if c == b'{' as u16 {
        let inner = skip_spaces(text, at + 1);
        let &first = text.get(inner)?;
        let letter_end = if first == b'\\' as u16
            && matches!(text.get(inner + 1), Some(&n) if n == b'i' as u16 || n == b'j' as u16)
        {
            inner + 2
        } else {
            let (code, len) = code_point(text, inner);
            if !is_letter(code) {
                return None;
            }
            inner + len
        };
        let close = skip_spaces(text, letter_end);
        if text.get(close) != Some(&(b'}' as u16)) {
            return None;
        }
        return Some((inner, letter_end, close + 1));
    }
    let (code, len) = code_point(text, at);
    is_letter(code).then_some((at, at + len, at + len))
}

/// Appends the decoded `source` to `out`: accent commands become a letter and
/// a combining mark, and braces are dropped.
pub fn decode_into(source: &[u16], out: &mut Vec<u16>) {
    let mut index = 0;
    while index < source.len() {
        let c = source[index];
        if c == b'\\' as u16 {
            if let Some(mark) = source.get(index + 1).copied().and_then(mark) {
                if let Some((start, end, after)) = accented(source, index + 2) {
                    let mut removed = false;
                    for &letter in &source[start..end] {
                        // `.replace("\\", "")` drops the first backslash only.
                        if letter == b'\\' as u16 && !removed {
                            removed = true;
                        } else if letter != b'{' as u16 && letter != b'}' as u16 {
                            out.push(letter);
                        }
                    }
                    out.push(mark);
                    index = after;
                    continue;
                }
            }
        }
        if c != b'{' as u16 && c != b'}' as u16 {
            out.push(c);
        }
        index += 1;
    }
}

pub fn decode(source: &[u16]) -> Vec<u16> {
    let mut out = Vec::with_capacity(source.len());
    decode_into(source, &mut out);
    out
}
