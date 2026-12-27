import { expect, test } from "bun:test";

import { EditorState, type TransactionSpec } from "@codemirror/state";
import * as Y from "yjs";

import { formatDocument } from "./format.ts";

const source = String.raw`\begin{itemize}
\item One
      \item Two
\end{itemize}
A line that is already formatted.
\begin{proof}
Trivial.
\end{proof}
`;

/** Shares edits the way y-codemirror does, which needs a browser. */
function sharedView(text: Y.Text) {
  const view = {
    state: EditorState.create({ doc: text.toString() }),
    dispatch(spec: TransactionSpec) {
      const { state, changes } = view.state.update(spec);
      view.state = state;
      text.doc!.transact(() => {
        let shift = 0;
        changes.iterChanges((from, to, _fromB, _toB, insert) => {
          text.delete(from + shift, to - from);
          text.insert(from + shift, insert.toString());
          shift += insert.length - (to - from);
        });
      });
    },
  };
  return view;
}

function copyOf(doc: Y.Doc) {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}

test("formatting keeps a collaborator's cursor and what they type meanwhile", async () => {
  const doc = new Y.Doc();
  const text = doc.getText("content");
  text.insert(0, source);
  const peerDoc = copyOf(doc);
  const peerText = peerDoc.getText("content");

  const cursorAt = source.indexOf("already");
  const cursor = Y.createRelativePositionFromTypeIndex(peerText, cursorAt);
  await formatDocument(sharedView(text));
  peerText.insert(cursorAt, "(I typed this) ");
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(peerDoc));
  Y.applyUpdate(peerDoc, Y.encodeStateAsUpdate(doc));

  const formatted = String.raw`\begin{itemize}
  \item One
  \item Two
\end{itemize}
A line that is (I typed this) already formatted.
\begin{proof}
  Trivial.
\end{proof}
`;
  expect(text.toString()).toBe(formatted);
  expect(peerText.toString()).toBe(formatted);
  expect(Y.createAbsolutePositionFromRelativePosition(cursor, doc)?.index).toBe(
    formatted.indexOf("already"),
  );
});
