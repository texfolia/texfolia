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

    /// Adds `text`, which must be ASCII, to `out`.
    fn push_ascii(text: &[Self], out: &mut String);

    /// Whether an offset in `text` is also its UTF-16 length up to there.
    fn is_ascii_or_utf16(text: &[Self]) -> bool;

    /// The offset of the first line feed or carriage return at or after
    /// `from`, or the length.
    fn find_break(text: &[Self], from: usize) -> usize;

    /// The end of the run of ASCII letters that starts at `from`.
    fn letters_end(text: &[Self], from: usize) -> usize;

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

/// The lowest bit of each lane of a word: of eight bytes, or four UTF-16 units.
const BYTES: u64 = 0x0101_0101_0101_0101;
const UNITS: u64 = 0x0001_0001_0001_0001;

#[inline(always)]
fn word(units: &[u16; 4]) -> u64 {
    let [a, b, c, d] = units.map(u64::from);
    a | b << 16 | c << 32 | d << 48
}

/// The lanes of `word` equal to `unit`: each one's high bit, `HIGH`, is set.
/// Lanes after the first one may be set too, but none before it.
#[inline(always)]
fn equal<const ONES: u64, const HIGH: u64>(word: u64, unit: u64) -> u64 {
    let zero = word ^ (unit * ONES);
    zero.wrapping_sub(ONES) & !zero & (HIGH * ONES)
}

/// The lanes of `word` that aren't ASCII letters, marked as in `equal`.
#[inline(always)]
fn not_letters<const ONES: u64, const HIGH: u64>(word: u64) -> u64 {
    let high = HIGH * ONES;
    // With the high bit cleared, the additions can't carry into the next lane.
    let lower = (word | (0x20 * ONES)) & !high;
    let from_a = lower + (HIGH - u64::from(b'a')) * ONES;
    let past_z = lower + (HIGH - u64::from(b'z') - 1) * ONES;
    (!from_a | past_z | word) & high
}

impl Unit for u8 {
    const UTF16: bool = false;

    fn is_ascii_or_utf16(text: &[u8]) -> bool {
        text.is_ascii()
    }

    #[inline]
    fn find_break(text: &[u8], mut from: usize) -> usize {
        while let Some(chunk) = text.get(from..).and_then(|rest| rest.first_chunk::<8>()) {
            let word = u64::from_le_bytes(*chunk);
            let found = equal::<BYTES, 0x80>(word, 10) | equal::<BYTES, 0x80>(word, 13);
            if found != 0 {
                return from + (found.trailing_zeros() / 8) as usize;
            }
            from += 8;
        }
        while text.get(from).is_some_and(|unit| !matches!(unit, 10 | 13)) {
            from += 1;
        }
        from.min(text.len())
    }

    #[inline]
    fn letters_end(text: &[u8], mut from: usize) -> usize {
        // A word's length is what the scanner's branches can't predict, so
        // find it without one for each letter.
        while let Some(chunk) = text.get(from..).and_then(|rest| rest.first_chunk::<8>()) {
            let other = not_letters::<BYTES, 0x80>(u64::from_le_bytes(*chunk));
            if other != 0 {
                return from + (other.trailing_zeros() / 8) as usize;
            }
            from += 8;
        }
        while text.get(from).is_some_and(u8::is_ascii_alphabetic) {
            from += 1;
        }
        from
    }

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

    fn push_ascii(text: &[u8], out: &mut String) {
        out.push_str(core::str::from_utf8(text).expect("ASCII text"));
    }

    fn contains(text: &[u8], unit: u8) -> bool {
        text.contains(&unit)
    }

    fn find(text: &[u8], unit: u8, mut from: usize) -> Option<usize> {
        while let Some(chunk) = text.get(from..)?.first_chunk::<8>() {
            let found = equal::<BYTES, 0x80>(u64::from_le_bytes(*chunk), u64::from(unit));
            if found != 0 {
                return Some(from + (found.trailing_zeros() / 8) as usize);
            }
            from += 8;
        }
        let rest = text[from..].iter().position(|&u| u == unit)?;
        Some(from + rest)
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

    fn is_ascii_or_utf16(_: &[u16]) -> bool {
        true
    }

    #[inline]
    fn find_break(text: &[u16], mut from: usize) -> usize {
        while let Some(chunk) = text.get(from..).and_then(|rest| rest.first_chunk::<4>()) {
            let word = word(chunk);
            let found = equal::<UNITS, 0x8000>(word, 10) | equal::<UNITS, 0x8000>(word, 13);
            if found != 0 {
                return from + (found.trailing_zeros() / 16) as usize;
            }
            from += 4;
        }
        while text.get(from).is_some_and(|unit| !matches!(unit, 10 | 13)) {
            from += 1;
        }
        from.min(text.len())
    }

    #[inline]
    fn letters_end(text: &[u16], mut from: usize) -> usize {
        while let Some(chunk) = text.get(from..).and_then(|rest| rest.first_chunk::<4>()) {
            let other = not_letters::<UNITS, 0x8000>(word(chunk));
            if other != 0 {
                return from + (other.trailing_zeros() / 16) as usize;
            }
            from += 4;
        }
        while text
            .get(from)
            .is_some_and(|&unit| unit < 0x80 && (unit as u8).is_ascii_alphabetic())
        {
            from += 1;
        }
        from
    }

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
        if text.iter().fold(0, |all, unit| all | unit) < 0x80 {
            let bytes = text.iter().map(|&unit| unit as u8).collect();
            return String::from_utf8(bytes).expect("ASCII text");
        }
        String::from_utf16_lossy(text)
    }

    fn push_ascii(text: &[u16], out: &mut String) {
        // A block at a time on the stack, narrowed without a branch for each.
        for block in text.chunks(64) {
            let mut bytes = [0; 64];
            for (byte, &unit) in bytes.iter_mut().zip(block) {
                *byte = unit as u8;
            }
            out.push_str(core::str::from_utf8(&bytes[..block.len()]).expect("ASCII text"));
        }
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

#[cfg(test)]
mod tests {
    use alloc::{vec, vec::Vec};

    use super::Unit;

    #[test]
    fn finds_the_first_break() {
        for (length, fill) in (0..40).flat_map(|length| [(length, 11), (length, 0x8a)]) {
            for unit in [10, 13] {
                let mut bytes = vec![fill; 40];
                bytes[length..].fill(unit);
                let units: Vec<u16> = bytes.iter().map(|&byte| u16::from(byte) * 0x101).collect();
                let mut breaks = units.clone();
                breaks[length] = u16::from(unit);
                for from in 0..=length {
                    assert_eq!(u8::find_break(&bytes, from), length);
                    assert_eq!(u16::find_break(&breaks, from), length);
                }
                assert_eq!(u8::find_break(&bytes[..length], 0), length);
                assert_eq!(u16::find_break(&units, 0), 40);
            }
        }
    }

    #[test]
    fn letters_end_at_the_first_unit_that_is_not_one() {
        for length in 0..20 {
            for other in 0..=u16::MAX {
                let letter = u8::try_from(other).is_ok_and(|unit| unit.is_ascii_alphabetic());
                if letter || (other > 0x200 && other % 0x101 > 1) {
                    continue;
                }
                let mut units = vec![u16::from(b'z'); 20];
                units[length] = other;
                assert_eq!(u16::letters_end(&units, 0), length, "{other:#x}");
                assert_eq!(u16::letters_end(&units[..length], 0), length);
                if let Ok(other) = u8::try_from(other) {
                    let mut bytes = vec![b'A'; 20];
                    bytes[length] = other;
                    assert_eq!(u8::letters_end(&bytes, 0), length, "{other:#x}");
                    assert_eq!(u8::letters_end(&bytes[..length], 0), length);
                }
            }
        }
        for letter in (b'a'..=b'z').chain(b'A'..=b'Z') {
            assert_eq!(u8::letters_end(&[letter; 9], 1), 9);
            assert_eq!(u16::letters_end(&[u16::from(letter); 9], 1), 9);
        }
        assert_eq!(u8::letters_end(b"ab", 5), 5);
    }
}
