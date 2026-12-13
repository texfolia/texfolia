import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

export type EditorCommand =
  | "undo"
  | "redo"
  | "find"
  | "format"
  | "wrap"
  | "symbols"
  | "figure"
  | "table"
  | "cut"
  | "copy"
  | "paste"
  | "selectAll";

export type ScrollAnchor = { pos: number; margin: number };

export type EditorSnapshot = {
  anchor: number;
  head: number;
  scroll?: ScrollAnchor;
};

export type EditorJump = {
  line: number;
  column?: number;
  length?: number;
  range?: { from: number; to: number };
};

export function selectedLines(state: EditorState) {
  const { main } = state.selection;
  const { from, to } = main.empty ? state.doc.lineAt(main.head) : main;
  // A selection that ends at the start of a line does not include that line.
  const end = to > from && state.doc.lineAt(to).from === to ? to - 1 : to;
  return {
    text: state.sliceDoc(from, to),
    from: state.doc.lineAt(from).number,
    to: state.doc.lineAt(end).number,
  };
}

export function jumpTo(view: EditorView, jump: EditorJump) {
  if (jump.range) {
    const from = Math.min(jump.range.from, view.state.doc.length);
    view.dispatch({
      effects: EditorView.scrollIntoView(from, { y: "center" }),
    });
    return;
  }
  const line = view.state.doc.line(Math.min(jump.line, view.state.doc.lines));
  const anchor = line.from + Math.min((jump.column ?? 1) - 1, line.length);
  view.dispatch({
    selection: {
      anchor,
      head: Math.min(anchor + (jump.length ?? 0), line.to),
    },
    scrollIntoView: true,
  });
  view.focus();
}

export function restoreSnapshot(
  view: EditorView,
  { anchor, head, scroll }: EditorSnapshot,
) {
  const clamp = (position: number) =>
    Math.min(Math.max(position, 0), view.state.doc.length);
  view.dispatch({
    selection: { anchor: clamp(anchor), head: clamp(head) },
    effects: scroll
      ? EditorView.scrollIntoView(clamp(scroll.pos), {
          y: "start",
          yMargin: scroll.margin,
        })
      : undefined,
    scrollIntoView: !scroll,
  });
}
