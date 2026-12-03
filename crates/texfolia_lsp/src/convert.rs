use std::collections::HashMap;

use lsp_types::{
    CodeAction, CodeActionKind, Diagnostic as LspDiagnostic, DiagnosticSeverity, NumberOrString,
    Position, Range, TextEdit as LspTextEdit, Uri, WorkspaceEdit,
};
use texfolia_core::diagnostics::{
    Diagnostic as CoreDiagnostic, Fix, Location, RuleLevel, TextEdit as CoreTextEdit,
};

pub const SOURCE_NAME: &str = "texfolia";
pub const CODE_ACTION_FIX_ALL_TEXFOLIA: &str = "source.fixAll.texfolia";

/// Convert a 0-based UTF-16 LSP `Position` into a UTF-16 code unit offset in `units`.
/// Clamps out-of-range lines to EOF and out-of-range columns to the end of that line.
pub fn lsp_position_to_utf16_offset(units: &[u16], pos: Position) -> usize {
    let target_line = pos.line as usize;
    let target_char = pos.character as usize;

    let mut line = 0usize;
    let mut i = 0usize;
    let mut line_start = 0usize;

    while i < units.len() && line < target_line {
        match units[i] {
            13 if units.get(i + 1) == Some(&10) => {
                i += 2;
                line += 1;
                line_start = i;
            }
            10 | 13 => {
                i += 1;
                line += 1;
                line_start = i;
            }
            _ => i += 1,
        }
    }

    if line < target_line {
        return units.len();
    }

    // Find end of this line (before line terminator).
    let mut line_end = line_start;
    while line_end < units.len() && units[line_end] != 10 && units[line_end] != 13 {
        line_end += 1;
    }

    line_start + target_char.min(line_end - line_start)
}

/// Compute the LSP `Range` covering the entire UTF-16 document.
pub fn full_document_range(units: &[u16]) -> Range {
    let mut line = 0u32;
    let mut col = 0u32;
    let mut i = 0usize;

    while i < units.len() {
        match units[i] {
            13 if units.get(i + 1) == Some(&10) => {
                i += 2;
                line += 1;
                col = 0;
            }
            10 | 13 => {
                i += 1;
                line += 1;
                col = 0;
            }
            _ => {
                i += 1;
                col += 1;
            }
        }
    }

    Range {
        start: Position {
            line: 0,
            character: 0,
        },
        end: Position {
            line,
            character: col,
        },
    }
}

/// Convert a 1-based UTF-16 `texfolia_core::Location` to a 0-based UTF-16 LSP `Range`.
pub fn location_to_range(location: &Location, units: &[u16]) -> Range {
    let start_line = location.line.saturating_sub(1) as u32;
    let end_line = location.end_line.unwrap_or(location.line).saturating_sub(1) as u32;

    match (location.column, location.end_column) {
        (Some(col), Some(end_col)) => Range {
            start: Position {
                line: start_line,
                character: col.saturating_sub(1) as u32,
            },
            end: Position {
                line: end_line,
                character: end_col.saturating_sub(1) as u32,
            },
        },
        (Some(col), None) => {
            let start = Position {
                line: start_line,
                character: col.saturating_sub(1) as u32,
            };
            let end = Position {
                line: end_line,
                character: line_utf16_len(units, end_line as usize) as u32,
            };
            Range { start, end }
        }
        (None, _) => Range {
            start: Position {
                line: start_line,
                character: 0,
            },
            end: Position {
                line: end_line,
                character: line_utf16_len(units, end_line as usize) as u32,
            },
        },
    }
}

fn line_utf16_len(units: &[u16], target_line: usize) -> usize {
    let mut line = 0usize;
    let mut i = 0usize;
    let mut line_start = 0usize;

    while i < units.len() && line < target_line {
        match units[i] {
            13 if units.get(i + 1) == Some(&10) => {
                i += 2;
                line += 1;
                line_start = i;
            }
            10 | 13 => {
                i += 1;
                line += 1;
                line_start = i;
            }
            _ => i += 1,
        }
    }

    if line < target_line {
        return 0;
    }

    let mut line_end = line_start;
    while line_end < units.len() && units[line_end] != 10 && units[line_end] != 13 {
        line_end += 1;
    }
    line_end - line_start
}

pub fn severity_to_lsp(level: RuleLevel) -> Option<DiagnosticSeverity> {
    match level {
        RuleLevel::Off => None,
        RuleLevel::Error => Some(DiagnosticSeverity::ERROR),
        RuleLevel::Warning => Some(DiagnosticSeverity::WARNING),
        RuleLevel::Info => Some(DiagnosticSeverity::INFORMATION),
        RuleLevel::Hint => Some(DiagnosticSeverity::HINT),
    }
}

pub fn diagnostic_to_lsp(diag: &CoreDiagnostic, units: &[u16]) -> Option<LspDiagnostic> {
    let severity = severity_to_lsp(diag.severity)?;
    Some(LspDiagnostic {
        range: location_to_range(&diag.location, units),
        severity: Some(severity),
        code: Some(NumberOrString::String(diag.code.to_string())),
        code_description: None,
        source: Some(SOURCE_NAME.to_string()),
        message: diag.message.clone(),
        related_information: None,
        tags: None,
        data: None,
    })
}

pub fn text_edit_to_lsp(edit: &CoreTextEdit, units: &[u16]) -> LspTextEdit {
    LspTextEdit {
        range: location_to_range(&edit.location, units),
        new_text: edit.text.clone(),
    }
}

pub fn fix_to_code_action(
    uri: &Uri,
    fix: &Fix,
    lsp_diag: &LspDiagnostic,
    units: &[u16],
) -> CodeAction {
    let title = if fix.safe {
        fix.title.clone()
    } else {
        format!("{} (unsafe)", fix.title)
    };
    let edits: Vec<LspTextEdit> = fix
        .edits
        .iter()
        .map(|edit| text_edit_to_lsp(edit, units))
        .collect();
    #[allow(clippy::mutable_key_type)]
    let mut changes = HashMap::new();
    changes.insert(uri.clone(), edits);

    CodeAction {
        title,
        kind: Some(CodeActionKind::QUICKFIX),
        diagnostics: Some(vec![lsp_diag.clone()]),
        edit: Some(WorkspaceEdit {
            changes: Some(changes),
            document_changes: None,
            change_annotations: None,
        }),
        command: None,
        is_preferred: Some(fix.safe),
        disabled: None,
        data: None,
    }
}

/// Returns true if two LSP ranges overlap or touch (e.g., cursor placed on a diagnostic).
pub fn ranges_overlap(a: Range, b: Range) -> bool {
    a.start <= b.end && b.start <= a.end
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_positions_with_crlf_and_surrogate_pairs() {
        // "a😀b\r\ncd"
        // line 0: 'a' (0), '😀' (1..3 in UTF-16), 'b' (3), '\r' (4), '\n' (5)
        // line 1: 'c' (6), 'd' (7)
        let units: Vec<u16> = "a😀b\r\ncd".encode_utf16().collect();
        assert_eq!(lsp_position_to_utf16_offset(&units, Position::new(0, 0)), 0);
        assert_eq!(lsp_position_to_utf16_offset(&units, Position::new(0, 3)), 3);
        // Past EOL clamps to before \r\n (offset 4)
        assert_eq!(
            lsp_position_to_utf16_offset(&units, Position::new(0, 99)),
            4
        );
        assert_eq!(lsp_position_to_utf16_offset(&units, Position::new(1, 0)), 6);
        assert_eq!(lsp_position_to_utf16_offset(&units, Position::new(1, 2)), 8);
        assert_eq!(lsp_position_to_utf16_offset(&units, Position::new(5, 0)), 8);

        let full = full_document_range(&units);
        assert_eq!(full.start, Position::new(0, 0));
        assert_eq!(full.end, Position::new(1, 2));
    }
}
