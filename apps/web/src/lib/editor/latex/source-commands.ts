import { snippet } from "@codemirror/autocomplete";
import { EditorSelection } from "@codemirror/state";
import type { EditorView, KeyBinding } from "@codemirror/view";

/** Puts the selection in a command such as `\textbf`, or takes it out. */
function toggleCommand(view: EditorView, name: string) {
  const { state } = view;
  const before = `\\${name}{`;
  view.dispatch(
    state.changeByRange(({ from, to }) => {
      const start = from - before.length;
      const isWrapped =
        start >= 0 &&
        state.sliceDoc(start, from) === before &&
        state.sliceDoc(to, to + 1) === "}";
      return isWrapped
        ? {
            changes: [
              { from: start, to: from },
              { from: to, to: to + 1 },
            ],
            range: EditorSelection.range(start, to - before.length),
          }
        : {
            changes: [
              { from, insert: before },
              { from: to, insert: "}" },
            ],
            range: EditorSelection.range(
              from + before.length,
              to + before.length,
            ),
          };
    }),
    { userEvent: "input", scrollIntoView: true },
  );
  view.focus();
}

const blocks = {
  figure: `\\begin{figure}
	\\centering
	\\includegraphics[width=0.8\\textwidth]{\${image}}
	\\caption{\${caption}}
	\\label{fig:\${label}}
\\end{figure}`,
  table: `\\begin{table}
	\\centering
	\\caption{\${caption}}
	\\label{tab:\${label}}
	\\begin{tabular}{ll}
		\${a} & \${b} \\\\
	\\end{tabular}
\\end{table}`,
  itemize: `\\begin{itemize}
	\\item \${item}
\\end{itemize}`,
  enumerate: `\\begin{enumerate}
	\\item \${item}
\\end{enumerate}`,
};

/** Inserts an environment on lines of its own, with its blanks to fill in. */
function insertBlock(view: EditorView, kind: keyof typeof blocks) {
  const { from, to } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const isBlank = !line.text.slice(0, from - line.from).trim();
  snippet(`${isBlank ? "" : "\n"}${blocks[kind]}`)(view, null, from, to);
  view.focus();
}

/** What the Insert and Format menus do in the source of a LaTeX file. */
export const latexActions = (view: EditorView) => ({
  bold: { run: () => toggleCommand(view, "textbf") },
  italic: { run: () => toggleCommand(view, "emph") },
  code: { run: () => toggleCommand(view, "texttt") },
  section: { run: () => toggleCommand(view, "section") },
  subsection: { run: () => toggleCommand(view, "subsection") },
  cite: { run: () => toggleCommand(view, "cite") },
  bullets: { run: () => insertBlock(view, "itemize") },
  numbering: { run: () => insertBlock(view, "enumerate") },
  figure: { run: () => insertBlock(view, "figure") },
  table: { run: () => insertBlock(view, "table") },
});

const key = (
  name: string,
  action: keyof ReturnType<typeof latexActions>,
): KeyBinding => ({
  key: name,
  run: (view) => {
    if (view.state.readOnly) return false;
    latexActions(view)[action].run();
    return true;
  },
});

/** The keys the menus show, which the visual editor has as well. */
export const latexKeymap = [
  key("Mod-b", "bold"),
  key("Mod-i", "italic"),
  key("Mod-e", "code"),
  key("Mod-Alt-2", "section"),
  key("Mod-Alt-3", "subsection"),
  key("Mod-Alt-7", "numbering"),
  key("Mod-Alt-8", "bullets"),
];
