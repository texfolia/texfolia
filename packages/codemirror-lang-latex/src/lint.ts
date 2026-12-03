import type { Diagnostic as CodeMirrorDiagnostic } from "@codemirror/lint";
import type { EditorState } from "@codemirror/state";
import type { Diagnostic } from "@texfolia/latex";

/**
 * A toolchain diagnostic in `state`'s document as a CodeMirror diagnostic.
 * Its range is clamped to the document; a whole-line diagnostic covers its
 * lines' text. Fixes become actions, and unsafe ones are labelled so.
 */
export function toCodeMirrorDiagnostic(
  state: EditorState,
  diagnostic: Diagnostic,
): CodeMirrorDiagnostic {
  const { from, to } = offsetsIn(state, diagnostic);
  return {
    from,
    to,
    severity: diagnostic.severity,
    message: diagnostic.message,
    source: diagnostic.code,
    ...(diagnostic.fixes?.length && {
      // An unsafe fix may change what the document means, so it says so.
      actions: diagnostic.fixes.map((fix) => ({
        name: fix.safe ? fix.title : `${fix.title} (unsafe)`,
        apply(view) {
          view.dispatch({
            changes: fix.edits.map((edit) => ({
              ...offsetsIn(view.state, edit),
              insert: edit.text,
            })),
          });
        },
      })),
    }),
  };
}

function offsetsIn(
  state: EditorState,
  range: Pick<Diagnostic, "line" | "column" | "endLine" | "endColumn">,
): { from: number; to: number } {
  const { doc } = state;
  const line = (number: number) =>
    doc.line(Math.max(1, Math.min(number, doc.lines)));
  const at = (number: number, column: number | undefined, end: boolean) => {
    const target = line(number);
    if (column === undefined) return end ? target.to : target.from;
    return Math.min(target.from + Math.max(column, 1) - 1, target.to);
  };
  const from = at(range.line, range.column, false);
  const to = at(
    range.endLine ?? range.line,
    range.column === undefined ? undefined : range.endColumn,
    true,
  );
  return { from, to: Math.max(from, to) };
}
