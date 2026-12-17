import { Compartment, EditorState } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
} from "@codemirror/view";
import { latex } from "@texfolia/codemirror-lang-latex";
import { createEffect, onSettled } from "solid-js";

import { editorTheme } from "~/lib/editor/themes/theme-extensions";
import type { ResolvedTheme } from "~/lib/editor/themes/themes";

import styles from "~/styles/appearance.module.css";

const sampleLatex = [
  "\\section{Wave motion}",
  "% Periodic solution",
  "For frequency $f$,",
  "\\begin{equation}",
  "  y = A \\sin(2 \\pi f t)",
  "\\end{equation}",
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
      selection: { anchor: sampleLatex.indexOf("y =") },
      extensions: [
        latex({ enableAutocomplete: false }),
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        EditorView.contentAttributes.of({
          "aria-label": `${props.theme.mode === "light" ? "Light" : "Dark"} theme editor preview`,
        }),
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
    />
  );
}
