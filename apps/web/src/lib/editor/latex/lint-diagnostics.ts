import {
  type Diagnostic as EditorDiagnostic,
  forceLinting,
} from "@codemirror/lint";
import type { Text } from "@codemirror/state";
import type { Diagnostic } from "@texfolia/latex";

function offset(doc: Text, line: number, column = 1) {
  const { from, to } = doc.line(Math.max(1, Math.min(line, doc.lines)));
  return Math.min(from + column - 1, to);
}

/** The offsets of a problem or edit; without a column, of its whole lines. */
function range(
  doc: Text,
  { line, column, endLine = line, endColumn }: Omit<Diagnostic, "message">,
) {
  const from = offset(doc, line, column);
  const to = offset(doc, endLine, column ? (endColumn ?? column) : Infinity);
  return { from, to: Math.max(from, to) };
}

/**
 * A toolchain diagnostic as CodeMirror shows it. Its fixes are actions when
 * `fixable`: the problem was found in `doc` as it is, and it can be edited.
 */
export function toEditorDiagnostic(
  doc: Text,
  diagnostic: Diagnostic,
  fixable: boolean,
): EditorDiagnostic {
  return {
    ...range(doc, diagnostic),
    severity: diagnostic.severity,
    message: diagnostic.message,
    source: diagnostic.code,
    actions: fixable
      ? diagnostic.fixes?.map(({ title, edits }) => ({
          name: title,
          apply(view) {
            // Typing since then moved the text; check again for a new fix.
            if (!view.state.doc.eq(doc)) return forceLinting(view);
            view.dispatch({
              changes: edits.map((edit) => ({
                ...range(doc, { ...diagnostic, ...edit }),
                insert: edit.text,
              })),
              userEvent: "input.complete",
            });
          },
        }))
      : [],
  };
}
