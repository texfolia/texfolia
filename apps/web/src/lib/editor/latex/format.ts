import type { EditorState, TransactionSpec } from "@codemirror/state";

/**
 * Replaces only what the formatter changes, so that collaborators' cursors and
 * the text they are typing stay in place.
 */
export async function formatDocument(view: {
  readonly state: EditorState;
  dispatch(spec: TransactionSpec): void;
}) {
  const { doc } = view.state;
  const { formatEdits } = await import("@texfolia/fmt");
  const { edits } = await formatEdits(doc.toString());
  // Someone may have typed while the formatter was loading.
  if (view.state.doc !== doc || !edits.length) return;
  view.dispatch({ changes: edits });
}
