//! Balanced groups and spaces, as in the TypeScript `scan.ts`.

use crate::unicode::is_space;

/// The index of the first non-space at or after `index`.
#[inline]
pub fn skip_space(source: &[u16], mut index: usize) -> usize {
    while index < source.len() && is_space(source[index]) {
        index += 1;
    }
    index
}

/// A balanced group: its contents are `start + 1..text_end`, and scanning
/// resumes at `end`.
#[derive(Clone, Copy, Debug)]
pub struct Group {
    pub text_start: usize,
    pub text_end: usize,
    pub end: usize,
}

/// `scanBalanced`: the group opened by `open` at `start`, skipping escaped
/// characters, or the rest of `source` if it never closes and
/// `unclosed_to_end` is set.
pub fn scan_balanced(
    source: &[u16],
    start: usize,
    open: u16,
    close: u16,
    unclosed_to_end: bool,
) -> Option<Group> {
    if source.get(start) != Some(&open) {
        return None;
    }
    let mut depth = 1usize;
    let mut index = start + 1;
    while index < source.len() {
        let c = source[index];
        if c == b'\\' as u16 {
            index += 2;
            continue;
        }
        if c == open {
            depth += 1;
        } else if c == close {
            depth -= 1;
            if depth == 0 {
                return Some(Group { text_start: start + 1, text_end: index, end: index + 1 });
            }
        }
        index += 1;
    }
    unclosed_to_end.then_some(Group {
        text_start: start + 1,
        text_end: source.len(),
        end: source.len(),
    })
}
