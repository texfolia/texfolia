import type { EditorView } from "@uiw/react-codemirror";

import { addLatexPackage } from "#/lib/editor/symbols/symbols";

import { selectedLines } from "./position";

/**
 * An open editor, in source or visual mode, as the rest of the workspace
 * uses it. Offsets are in the source text, whichever mode shows it.
 */
export type EditorHandle = {
  /** The main selection. */
  selection: () => { from: number; to: number };
  /** The selected source, or the cursor's line, with its line numbers. */
  selectedLines: () => { text: string; from: number; to: number };
  /** Replaces the selection with source text and puts the cursor after it. */
  replaceSelection: (text: string) => void;
  /** Adds `\usepackage{name}` to this file's preamble. */
  addPackage: (name: string) => void;
  isConnected: () => boolean;
  focus: () => void;
};

export function codeMirrorHandle(view: EditorView): EditorHandle {
  return {
    selection: () => {
      const { from, to } = view.state.selection.main;
      return { from, to };
    },
    selectedLines: () => selectedLines(view.state),
    replaceSelection: (text) =>
      view.dispatch(view.state.replaceSelection(text)),
    addPackage: (name) => addLatexPackage(name)(view),
    isConnected: () => view.dom.isConnected,
    focus: () => view.focus(),
  };
}

/** `selectedLines` for plain source text and offsets. */
export function sourceLines(source: string, from: number, to: number) {
  const lineStart = (offset: number) =>
    source.lastIndexOf("\n", offset - 1) + 1;
  const lineEnd = (offset: number) => {
    const end = source.indexOf("\n", offset);
    return end === -1 ? source.length : end;
  };
  const lineNumber = (offset: number) => {
    let line = 1;
    for (
      let index = source.indexOf("\n");
      index >= 0 && index < offset;
      index = source.indexOf("\n", index + 1)
    )
      line++;
    return line;
  };
  if (from === to) {
    from = lineStart(from);
    to = lineEnd(to);
  }
  // A selection that ends at the start of a line does not include that line.
  const end = to > from && lineStart(to) === to ? to - 1 : to;
  return {
    text: source.slice(from, to),
    from: lineNumber(from),
    to: lineNumber(end),
  };
}
