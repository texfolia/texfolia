//! Character classes, matching the JavaScript regular expressions the
//! TypeScript extractor used (see `scripts/unicode-tables.ts`).

use crate::tables::{LETTER, SPACE, WORD};

const fn word_bits() -> [u64; 1024] {
    let mut bits = [0u64; 1024];
    let mut range = 0;
    while range < WORD.len() {
        let (start, end) = WORD[range];
        let mut code = start as usize;
        while code <= end as usize {
            bits[code >> 6] |= 1 << (code & 63);
            code += 1;
        }
        range += 1;
    }
    bits
}

static WORD_BITS: [u64; 1024] = word_bits();

/// `/[\p{L}\p{N}]/u` on one UTF-16 code unit. Surrogates never match.
#[inline(always)]
pub fn is_word(code: u16) -> bool {
    let code = code as usize;
    WORD_BITS[code >> 6] & (1 << (code & 63)) != 0
}

/// `/\s/` on one UTF-16 code unit.
#[inline(always)]
pub fn is_space(code: u16) -> bool {
    if code < 0x80 {
        return code == 0x20 || (0x09..=0x0D).contains(&code);
    }
    SPACE.iter().any(|&(start, end)| start <= code && code <= end)
}

/// `/\p{L}/u` on a code point.
pub fn is_letter(code: u32) -> bool {
    if code < 0x80 {
        return (code | 0x20).wrapping_sub(b'a' as u32) < 26;
    }
    LETTER
        .binary_search_by(|&(start, end)| {
            if end < code {
                std::cmp::Ordering::Less
            } else if start > code {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Equal
            }
        })
        .is_ok()
}

/// The code point at `index` and its length in code units, reading a lone
/// surrogate as itself, like JavaScript's `u` flag.
#[inline]
pub fn code_point(text: &[u16], index: usize) -> (u32, usize) {
    let high = text[index];
    if (0xD800..0xDC00).contains(&high) {
        if let Some(&low) = text.get(index + 1) {
            if (0xDC00..0xE000).contains(&low) {
                let code = 0x10000 + (((high as u32) - 0xD800) << 10) + (low as u32 - 0xDC00);
                return (code, 2);
            }
        }
    }
    (high as u32, 1)
}

/// `String.prototype.trim`, which removes exactly the `\s` characters.
pub fn trim(text: &[u16]) -> &[u16] {
    let start = text.iter().position(|&c| !is_space(c)).unwrap_or(text.len());
    let end = text.iter().rposition(|&c| !is_space(c)).map_or(start, |i| i + 1);
    &text[start..end]
}

/// Encodes ASCII as UTF-16, for comparisons with source text.
pub fn utf16(text: &str) -> Vec<u16> {
    text.encode_utf16().collect()
}

/// Whether `text` at `index` starts with the ASCII `pattern`.
#[inline]
pub fn starts_with(text: &[u16], index: usize, pattern: &[u8]) -> bool {
    index <= text.len()
        && text.len() - index >= pattern.len()
        && pattern.iter().zip(&text[index..]).all(|(&a, &b)| a as u16 == b)
}

/// Whether `text` equals the ASCII `pattern`.
#[inline]
pub fn eq_ascii(text: &[u16], pattern: &str) -> bool {
    text.len() == pattern.len() && pattern.bytes().zip(text).all(|(a, &b)| a as u16 == b)
}

/// `haystack.indexOf(needle, from)` on UTF-16 code units.
pub fn index_of(haystack: &[u16], needle: &[u16], from: usize) -> Option<usize> {
    let Some(&first) = needle.first() else {
        return Some(from.min(haystack.len()));
    };
    if needle.len() > haystack.len() {
        return None;
    }
    let last = haystack.len() - needle.len();
    let mut index = from;
    while index <= last {
        match haystack[index..=last].iter().position(|&c| c == first) {
            None => return None,
            Some(offset) => index += offset,
        }
        if haystack[index..index + needle.len()] == *needle {
            return Some(index);
        }
        index += 1;
    }
    None
}
