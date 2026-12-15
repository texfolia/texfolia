import { Compartment, EditorState } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
} from "@codemirror/view";
import { latex } from "@texfolia/codemirror-lang-latex";
import { createEffect, onSettled } from "solid-js";

import { editorTheme } from "~/features/editor/themes/theme-extensions";
import type { ResolvedTheme } from "~/features/editor/themes/themes";

import styles from "~/styles/appearance.module.css";

const sampleLatex = [
  "\\section{Introduction}",
  "% TODO: cite the survey",
  "Let $x^2 + y^2 = 1$ on the unit circle.",
  "\\begin{theorem}",
  "  Every bounded sequence has a convergent subsequence.",
  "\\end{theorem}",
  "\\includegraphics[width=0.8\\linewidth]{plot.pdf}",
].join("\n");

const fontSizeTheme = (fontSize: number) =>
  EditorView.theme({ "&": { fontSize: `${fontSize}px` } });

export function EditorPreview(props: {
  theme: ResolvedTheme;
  fontSize: number;
  wrapLines: boolean;
}) {
  let host: HTMLDivElement | undefined;
  let view: EditorView | undefined;
  const themeCompartment = new Compartment();
  const fontCompartment = new Compartment();
  const wrapCompartment = new Compartment();

  onSettled(() => {
    if (!host) return;
    const state = EditorState.create({
      doc: sampleLatex,
      selection: { anchor: 117 },
      extensions: [
        latex({ enableAutocomplete: false }),
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        themeCompartment.of(editorTheme(props.theme)),
        fontCompartment.of(fontSizeTheme(props.fontSize)),
        wrapCompartment.of(props.wrapLines ? EditorView.lineWrapping : []),
      ],
    });
    view = new EditorView({ state, parent: host });
    return () => {
      view?.destroy();
      view = undefined;
    };
  });

  createEffect(
    () => props.theme,
    (next) => {
      view?.dispatch({
        effects: themeCompartment.reconfigure(editorTheme(next)),
      });
    },
  );

  createEffect(
    () => props.fontSize,
    (size) => {
      view?.dispatch({
        effects: fontCompartment.reconfigure(fontSizeTheme(size)),
      });
    },
  );

  createEffect(
    () => props.wrapLines,
    (wrap) => {
      view?.dispatch({
        effects: wrapCompartment.reconfigure(
          wrap ? EditorView.lineWrapping : [],
        ),
      });
    },
  );

  return (
    <div
      ref={(element) => {
        host = element;
      }}
      class={styles.editorPreview}
      aria-label="LaTeX editor preview"
    />
  );
}
