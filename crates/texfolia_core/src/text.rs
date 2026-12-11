//! Text as code units. The CLI lints UTF-8 bytes and the editor lints UTF-16
//! units, so offsets match what each side already uses. The scanner only looks
//! at ASCII to find structure; everything else is "text".

use alloc::string::String;

use crate::unicode;

/// A code unit of a text: a UTF-8 byte or a UTF-16 unit.
pub trait Unit: Copy + Eq + Default + core::fmt::Debug + 'static {
    /// Whether each unit is one UTF-16 unit, so `utf16_len` is the length.
    const UTF16: bool;

    /// The unit's value. ASCII is the same in both encodings.
    fn code(self) -> u32;

    /// How many units the code point starting at `i` takes. A unit that
    /// doesn't start a code point counts as one.
    fn char_len(text: &[Self], i: usize) -> usize;

    /// The code point that ends at `i`, if it is in the Basic Multilingual
    /// Plane. A JavaScript string indexes by UTF-16 unit, so the TypeScript
    /// toolchain only ever saw half of a character outside it; such
    /// characters count as neither letters nor spaces here either.
    fn bmp_before(text: &[Self], i: usize) -> Option<u32>;

    /// The code point that starts at `i`, if it is in the Basic Multilingual
    /// Plane (see `bmp_before`).
    fn bmp_at(text: &[Self], i: usize) -> Option<u32>;

    /// How many UTF-16 units `text` takes: diagnostics' columns count them.
    fn utf16_len(text: &[Self]) -> usize;

    /// The text as a string, replacing invalid sequences.
    fn to_string(text: &[Self]) -> String;

    /// Whether `text` has a unit equal to `unit`.
    fn contains(text: &[Self], unit: u8) -> bool {
        text.iter().any(|u| u.code() == u32::from(unit))
    }

    /// The offset of the first unit at or after `from` equal to `unit`.
    fn find(text: &[Self], unit: u8, from: usize) -> Option<usize> {
        let unit = u32::from(unit);
        text.get(from..)?
            .iter()
            .position(|u| u.code() == unit)
            .map(|p| p + from)
    }
}

impl Unit for u8 {
    const UTF16: bool = false;

    #[inline]
    fn code(self) -> u32 {
        u32::from(self)
    }

    #[inline]
    fn char_len(text: &[u8], i: usize) -> usize {
        let len = match text[i] {
            0xc0..=0xdf => 2,
            0xe0..=0xef => 3,
            0xf0..=0xf7 => 4,
            _ => 1,
        };
        let mut n = 1;
        while n < len && i + n < text.len() && text[i + n] & 0xc0 == 0x80 {
            n += 1;
        }
        n
    }

    fn bmp_before(text: &[u8], i: usize) -> Option<u32> {
        if i == 0 {
            return None;
        }
        let mut start = i - 1;
        while start > 0 && i - start < 4 && text[start] & 0xc0 == 0x80 {
            start -= 1;
        }
        decode_utf8(text, start)
            .filter(|&(_, len)| start + len == i)
            .map(|(c, _)| c)
    }

    fn bmp_at(text: &[u8], i: usize) -> Option<u32> {
        decode_utf8(text, i).map(|(c, _)| c)
    }

    fn utf16_len(text: &[u8]) -> usize {
        // Most lines are ASCII, and `is_ascii` checks a word at a time. Without
        // this, many diagnostics on one long line cost seconds in the CLI.
        if text.is_ascii() {
            return text.len();
        }
        // Each byte that starts a code point counts one; four-byte ones count two.
        text.iter()
            .map(|&b| match b {
                0x80..=0xbf => 0,
                0xf0..=0xff => 2,
                _ => 1,
            })
            .sum()
    }

    fn to_string(text: &[u8]) -> String {
        String::from_utf8_lossy(text).into_owned()
    }

    fn contains(text: &[u8], unit: u8) -> bool {
        text.contains(&unit)
    }

    fn find(text: &[u8], unit: u8, from: usize) -> Option<usize> {
        text.get(from..)?
            .iter()
            .position(|&u| u == unit)
            .map(|p| p + from)
    }
}

/// The BMP code point starting at `i` and its length in bytes.
fn decode_utf8(text: &[u8], i: usize) -> Option<(u32, usize)> {
    let b = *text.get(i)?;
    let cont = |k: usize| {
        text.get(i + k)
            .filter(|&&c| c & 0xc0 == 0x80)
            .map(|&c| u32::from(c & 0x3f))
    };
    match b {
        0x00..=0x7f => Some((u32::from(b), 1)),
        0xc2..=0xdf => Some(((u32::from(b & 0x1f) << 6) | cont(1)?, 2)),
        0xe0..=0xef => {
            let c = (u32::from(b & 0x0f) << 12) | (cont(1)? << 6) | cont(2)?;
            (c >= 0x800 && !(0xd800..=0xdfff).contains(&c)).then_some((c, 3))
        }
        _ => None,
    }
}

impl Unit for u16 {
    const UTF16: bool = true;

    #[inline]
    fn code(self) -> u32 {
        u32::from(self)
    }

    #[inline]
    fn char_len(text: &[u16], i: usize) -> usize {
        if (0xd800..0xdc00).contains(&text[i])
            && text
                .get(i + 1)
                .is_some_and(|u| (0xdc00..0xe000).contains(u))
        {
            2
        } else {
            1
        }
    }

    fn bmp_before(text: &[u16], i: usize) -> Option<u32> {
        let u = *text.get(i.checked_sub(1)?)?;
        (!(0xd800..0xe000).contains(&u)).then_some(u32::from(u))
    }

    fn bmp_at(text: &[u16], i: usize) -> Option<u32> {
        let u = *text.get(i)?;
        (!(0xd800..0xe000).contains(&u)).then_some(u32::from(u))
    }

    fn utf16_len(text: &[u16]) -> usize {
        text.len()
    }

    fn to_string(text: &[u16]) -> String {
        String::from_utf16_lossy(text)
    }
}

/// The unit at `i`, or `u32::MAX` past the end.
#[inline]
pub(crate) fn at<U: Unit>(text: &[U], i: usize) -> u32 {
    match text.get(i) {
        Some(u) => u.code(),
        None => u32::MAX,
    }
}

/// Whether `text[from..]` starts with the ASCII `word`.
#[inline]
pub(crate) fn starts_with<U: Unit>(text: &[U], from: usize, word: &[u8]) -> bool {
    text.len() >= from + word.len()
        && text[from..from + word.len()]
            .iter()
            .zip(word)
            .all(|(u, &b)| u.code() == u32::from(b))
}

/// `text` as ASCII bytes in `buf`, or `None` if it is longer or not ASCII.
#[inline]
pub(crate) fn ascii<'b, U: Unit>(text: &[U], buf: &'b mut [u8; 32]) -> Option<&'b [u8]> {
    if text.len() > buf.len() {
        return None;
    }
    for (b, u) in buf.iter_mut().zip(text) {
        let c = u.code();
        if c >= 0x80 {
            return None;
        }
        *b = c as u8;
    }
    Some(&buf[..text.len()])
}

/// Whether the BMP code point is a letter or a digit, as JavaScript's
/// `/[\p{L}\p{N}]/u` decides.
#[inline]
pub(crate) fn is_word(c: u32) -> bool {
    if c < 0x80 {
        return (c as u8).is_ascii_alphanumeric();
    }
    unicode::is_word(c)
}

/// Whether the code point is whitespace as JavaScript's `\s` and `trim`
/// decide: spaces, line terminators and the byte-order mark.
#[inline]
pub(crate) fn is_js_space(c: u32) -> bool {
    matches!(c, 0x09..=0x0d | 0x20 | 0xa0 | 0x1680 | 0x2000..=0x200a | 0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000 | 0xfeff)
}

/// Whether the code point ends a line for JavaScript regular expressions' `^`,
/// `$` and `.`.
#[inline]
pub(crate) fn is_js_line_terminator(c: u32) -> bool {
    matches!(c, 0x0a | 0x0d | 0x2028 | 0x2029)
}
