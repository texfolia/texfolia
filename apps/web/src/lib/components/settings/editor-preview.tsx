import { Compartment, EditorState } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
} from "@codemirror/view";
import { latex } from "@texfolia/codemirror-lang-latex";
import { useEffect, useRef } from "react";

import { editorTheme } from "#lib/editor/themes/theme-extensions.ts";
import type { ResolvedTheme } from "#lib/editor/themes/themes.ts";

import styles from "./appearance-page.module.css";

const sample = `\\section{Wave motion}
% Periodic solution
For frequency $f$,
\\begin{equation}
  y = A \\sin(2 \\pi f t)
\\end{equation}`;

/** Sample LaTeX in a theme. Highlighting a theme redraws only its colors. */
export function EditorPreview({
  theme,
  fontSize,
  wrapLines,
}: {
  theme: ResolvedTheme;
  fontSize: number;
  wrapLines: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<{ view: EditorView; look: Compartment }>(null);
  const { mode } = theme;

  useEffect(() => {
    if (!hostRef.current) return;
    const look = new Compartment();
    const view = new EditorView({
      parent: hostRef.current,
      doc: sample,
      selection: { anchor: sample.indexOf("y =") },
      extensions: [
        latex({ enableAutocomplete: false }),
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        EditorView.contentAttributes.of({
          "aria-label": `${mode === "light" ? "Light" : "Dark"} theme editor preview`,
        }),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        look.of([]),
      ],
    });
    editorRef.current = { view, look };
    return () => {
      editorRef.current = null;
      view.destroy();
    };
  }, [mode]);

  useEffect(() => {
    const editor = editorRef.current;
    editor?.view.dispatch({
      effects: editor.look.reconfigure([
        editorTheme(theme),
        EditorView.theme({ "&": { fontSize: `${fontSize}px` } }),
        wrapLines ? EditorView.lineWrapping : [],
      ]),
    });
  }, [theme, fontSize, wrapLines]);

  return <div ref={hostRef} className={styles.editorPreview} />;
}
