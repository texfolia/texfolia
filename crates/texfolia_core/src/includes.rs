use alloc::{collections::BTreeMap, string::String, vec::Vec};

use crate::{
    Diagnostic, Document, EventKind, LintOptions, RuleLevel, Span,
    diagnostics::LineIndex,
    rules::RULES,
    scanner::{Keep, Scanner, State},
};

/// A statically resolvable `\input` or `\include` directive in a LaTeX file.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct IncludeDirective {
    /// Byte span covering the whole command and its target argument.
    pub span: Span,
    /// Raw target path written in the document (e.g. `chapters/one` or `part.tex`).
    pub target: String,
    /// `true` for `\include`, `false` for `\input`.
    pub is_include: bool,
}

/// Finds all statically resolvable `\input` and `\include` directives in `text`,
/// ignoring comments and verbatim environments.
pub fn find_includes(text: &str) -> Vec<IncludeDirective> {
    let Some(last) = last_candidate(text) else {
        return Vec::new();
    };
    let bytes = text.as_bytes();
    let mut commands = Vec::new();
    let mut collect = |scanner: &mut Scanner<u8>| {
        let events = scanner.events.drain(..);
        commands.extend(events.filter(|event| event.kind == EventKind::Command));
    };
    // Nothing after the last candidate matters, nor does any lint rule.
    let mut scanner = Scanner::new(bytes, State::default(), 0, Keep::EVENTS);
    scanner.run(0, |scanner, offset| {
        collect(scanner);
        offset > last
    });
    collect(&mut scanner);
    let mut found = Vec::new();
    for event in commands {
        let cmd = &text[event.span.from..event.span.to];
        let is_include = match cmd {
            r"\input" => false,
            r"\include" => true,
            _ => continue,
        };
        let mut cursor = event.span.to;
        while cursor < bytes.len() && matches!(bytes[cursor], b' ' | b'\t') {
            cursor += 1;
        }
        if cursor >= bytes.len() {
            continue;
        }
        if bytes[cursor] == b'{' {
            let content_start = cursor + 1;
            let mut end = content_start;
            let mut depth = 1usize;
            while end < bytes.len() && depth > 0 {
                match bytes[end] {
                    b'{' => depth += 1,
                    b'}' => depth -= 1,
                    b'\n' | b'\r' | b'%' => break,
                    _ => {}
                }
                if depth > 0 {
                    end += 1;
                }
            }
            if depth != 0 {
                continue;
            }
            let target = text[content_start..end].trim();
            if is_static_target(target) {
                found.push(IncludeDirective {
                    span: Span::new(event.span.from, end + 1),
                    target: String::from(target),
                    is_include,
                });
            }
        } else if !is_include && cursor > event.span.to {
            // TeX primitive `\input filename` (without braces).
            let start = cursor;
            let mut end = start;
            while end < bytes.len()
                && !matches!(
                    bytes[end],
                    b' ' | b'\t' | b'\n' | b'\r' | b'%' | b'{' | b'}' | b'\\'
                )
            {
                end += 1;
            }
            let target = &text[start..end];
            if is_static_target(target) {
                found.push(IncludeDirective {
                    span: Span::new(event.span.from, end),
                    target: String::from(target),
                    is_include: false,
                });
            }
        }
    }
    found
}

/// Where the last `\input` or `\include` in `text` is, before parsing it to
/// know whether it's a command: a name ends at the first character that isn't
/// a letter or `@`, so `\includegraphics` and `\inputencoding` don't count.
/// Most files with figures have `\includegraphics` and no include.
fn last_candidate(text: &str) -> Option<usize> {
    let bytes = text.as_bytes();
    let mut to = text.len();
    while let Some(found) = text[..to].rfind("\\in") {
        let rest = &bytes[found + 3..];
        let command = |name: &[u8]| {
            rest.starts_with(name)
                && !rest
                    .get(name.len())
                    .is_some_and(|&next| next.is_ascii_alphabetic() || next == b'@')
        };
        if command(b"put") || command(b"clude") {
            return Some(found);
        }
        to = found;
    }
    None
}

fn is_static_target(target: &str) -> bool {
    !target.is_empty() && !target.contains('\\') && !target.contains('#') && !target.contains('$')
}

/// One contiguous slice of a spliced multi-file buffer that came from `file_index`.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct SplicedSegment {
    pub file_index: usize,
    pub combined_from: usize,
    pub combined_to: usize,
    pub file_offset: usize,
}

/// Metadata for one file participating in a spliced multi-file lint pass.
pub struct SplicedFile<'a> {
    pub text: &'a str,
    pub path: Option<&'a str>,
    pub rules: Option<&'a BTreeMap<String, RuleLevel>>,
}

/// Lints a spliced multi-file buffer in a single parse, attributing every
/// diagnostic and fix back to its originating file and applying each file's
/// configured rule levels.
pub fn lint_spliced(
    combined: &str,
    segments: &[SplicedSegment],
    files: &[SplicedFile<'_>],
) -> Vec<Diagnostic> {
    if files.is_empty() || segments.is_empty() {
        return Vec::new();
    }

    let file_indices: Vec<LineIndex> = files
        .iter()
        .map(|file| LineIndex::new(file.text.as_bytes()))
        .collect();

    // If every file shares the exact same rule overrides, pass them directly;
    // otherwise enable every rule that is active in at least one file, and
    // filter/re-level per owning file below.
    let all_same_rules = files.windows(2).all(|pair| pair[0].rules == pair[1].rules);

    let union_rules = if all_same_rules {
        None
    } else {
        let mut map = BTreeMap::new();
        for rule in RULES {
            let any_enabled = files
                .iter()
                .any(|file| effective_level(rule.code, file.rules) != RuleLevel::Off);
            map.insert(
                String::from(rule.code),
                if any_enabled {
                    rule.level
                } else {
                    RuleLevel::Off
                },
            );
        }
        Some(map)
    };

    let options = LintOptions {
        rules: if all_same_rules {
            files[0].rules
        } else {
            union_rules.as_ref()
        },
        path: None,
    };

    let raw = Document::spanned_diagnostics(combined, options);
    let mut mapped = Vec::with_capacity(raw.len());

    for mut diagnostic in raw {
        let Some((file_index, span)) = remap_span(combined, segments, diagnostic.span) else {
            continue;
        };
        let file = &files[file_index];
        let level = effective_level(diagnostic.code, file.rules);
        if level == RuleLevel::Off {
            continue;
        }
        diagnostic.severity = level;
        let local_index = &file_indices[file_index];
        let locate = |span| local_index.range(file.text.as_bytes(), span);
        mapped.push(diagnostic.locate(file.path, locate(span), |edit_span| {
            let (edit_file, span) = remap_span(combined, segments, edit_span)?;
            (edit_file == file_index).then(|| locate(span))
        }));
    }

    mapped
}

fn effective_level(code: &str, rules: Option<&BTreeMap<String, RuleLevel>>) -> RuleLevel {
    LintOptions { rules, path: None }.level(code)
}

fn find_segment(segments: &[SplicedSegment], offset: usize) -> Option<SplicedSegment> {
    let idx = segments.partition_point(|seg| seg.combined_to <= offset);
    if let Some(&seg) = segments.get(idx)
        && offset >= seg.combined_from
        && offset <= seg.combined_to
    {
        return Some(seg);
    }
    // Check if `offset` sits right at the end of the previous segment (e.g. EOF diagnostic).
    if idx > 0 {
        let prev = segments[idx - 1];
        if offset == prev.combined_to {
            return Some(prev);
        }
    }
    None
}

fn remap_span(combined: &str, segments: &[SplicedSegment], span: Span) -> Option<(usize, Span)> {
    let boundary = |offset| {
        let offset = combined.ceil_char_boundary(offset);
        let bytes = combined.as_bytes();
        // Positions inside CRLF used to map to the end of the preceding line.
        if bytes.get(offset) == Some(&b'\n') && offset > 0 && bytes[offset - 1] == b'\r' {
            offset - 1
        } else {
            offset
        }
    };
    let from = boundary(span.from);
    let seg = find_segment(segments, from)?;
    let local_from = seg.file_offset + (from - seg.combined_from);
    let to = boundary(span.to).clamp(from, seg.combined_to);
    Some((
        seg.file_index,
        Span::new(local_from, local_from + (to - from)),
    ))
}

#[cfg(test)]
mod tests {
    use alloc::{string::String, vec::Vec};

    use super::find_includes;

    fn targets(text: &str) -> Vec<String> {
        find_includes(text)
            .into_iter()
            .map(|include| include.target)
            .collect()
    }

    #[test]
    fn finds_input_and_include_but_not_longer_commands() {
        assert!(targets(r"\includegraphics{fig}\inputencoding{utf8}\includeonly{a}").is_empty());
        assert!(targets(r"\input@path{x}\include@x{y}").is_empty());
        assert_eq!(targets(r"\input{a}\include{b}"), ["a", "b"]);
        assert_eq!(targets("\\includegraphics{f}\n\\input{c}"), ["c"]);
        assert_eq!(targets(r"\input d.tex"), ["d.tex"]);
        assert!(targets(r"\input").is_empty());
    }

    #[test]
    fn skips_comments_and_verbatim() {
        assert!(targets("% \\input{a}\n").is_empty());
        assert!(targets("\\begin{verbatim}\n\\input{a}\n\\end{verbatim}\n").is_empty());
    }
}
