use alloc::{collections::BTreeMap, string::String, vec::Vec};

use crate::{
    Diagnostic, Document, EventKind, Fix, LintOptions, RuleLevel, Span, TextEdit,
    diagnostics::{LineIndex, Location},
    rules::{RULES, Rule},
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
    if !text.contains("\\input") && !text.contains("\\include") {
        return Vec::new();
    }
    let bytes = text.as_bytes();
    let doc = Document::new(bytes.to_vec());
    let mut found = Vec::new();
    for event in doc.events() {
        if event.kind != EventKind::Command {
            continue;
        }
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

    let combined_index = LineIndex::new(combined.as_bytes());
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

    let raw = Document::for_lint(combined.as_bytes().to_vec()).diagnostics(options);
    let mut mapped = Vec::with_capacity(raw.len());

    for mut diagnostic in raw {
        let Some((file_index, location)) = remap_location(
            combined,
            &combined_index,
            segments,
            files,
            &file_indices,
            &diagnostic.location,
        ) else {
            continue;
        };
        let file = &files[file_index];
        let level = effective_level(diagnostic.code, file.rules);
        if level == RuleLevel::Off {
            continue;
        }
        diagnostic.severity = level;
        diagnostic.path = file.path.map(String::from);
        diagnostic.location = location;

        let mut new_fixes = Vec::with_capacity(diagnostic.fixes.len());
        for fix in diagnostic.fixes {
            let mut new_edits = Vec::with_capacity(fix.edits.len());
            let mut valid = true;
            for edit in fix.edits {
                match remap_location(
                    combined,
                    &combined_index,
                    segments,
                    files,
                    &file_indices,
                    &edit.location,
                ) {
                    Some((edit_file, edit_loc)) if edit_file == file_index => {
                        new_edits.push(TextEdit {
                            location: edit_loc,
                            text: edit.text,
                        });
                    }
                    _ => {
                        valid = false;
                        break;
                    }
                }
            }
            if valid && !new_edits.is_empty() {
                new_fixes.push(Fix {
                    title: fix.title,
                    edits: new_edits,
                    safe: fix.safe,
                });
            }
        }
        diagnostic.fixes = new_fixes;
        mapped.push(diagnostic);
    }

    mapped
}

fn effective_level(code: &str, rules: Option<&BTreeMap<String, RuleLevel>>) -> RuleLevel {
    if let Some(level) = rules.and_then(|map| map.get(code)) {
        return *level;
    }
    Rule::from_code(code).map_or(RuleLevel::Off, |rule| rule.meta().level)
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

fn remap_location(
    combined: &str,
    combined_index: &LineIndex,
    segments: &[SplicedSegment],
    files: &[SplicedFile<'_>],
    file_indices: &[LineIndex],
    location: &Location,
) -> Option<(usize, Location)> {
    let from = combined_index.offset(combined, location.line, location.column.unwrap_or(1))?;
    let seg = find_segment(segments, from)?;
    let local_from = seg.file_offset + (from - seg.combined_from);
    let file_text = files[seg.file_index].text.as_bytes();
    let local_index = &file_indices[seg.file_index];

    if location.column.is_none() {
        let (line, _) = local_index.position(file_text, local_from);
        return Some((seg.file_index, Location::line(line)));
    }

    let to = match (location.end_line, location.end_column) {
        (Some(end_line), Some(end_col)) => combined_index
            .offset(combined, end_line, end_col)
            .unwrap_or(from),
        _ => from,
    };
    let clamped_to = to.clamp(from, seg.combined_to);
    let local_to = seg.file_offset + (clamped_to - seg.combined_from);
    Some((
        seg.file_index,
        local_index.range(file_text, Span::new(local_from, local_to)),
    ))
}
