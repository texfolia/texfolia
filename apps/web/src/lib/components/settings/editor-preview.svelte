<script lang="ts">
  import { Compartment, EditorState } from "@codemirror/state";
  import {
    EditorView,
    highlightActiveLine,
    highlightActiveLineGutter,
    lineNumbers,
  } from "@codemirror/view";
  import { latex } from "@texfolia/codemirror-lang-latex";

  import { editorTheme } from "#lib/editor/themes/theme-extensions.ts";
  import type { ResolvedTheme } from "#lib/editor/themes/themes.ts";

  import styles from "./appearance-page.module.css";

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

  let {
    theme,
    fontSize,
    wrapLines,
  }: {
    theme: ResolvedTheme;
    fontSize: number;
    wrapLines: boolean;
  } = $props();

  let host: HTMLDivElement | undefined = $state();
  let view: EditorView | undefined;
  const themeCompartment = new Compartment();
  const fontCompartment = new Compartment();
  const wrapCompartment = new Compartment();

  $effect(() => {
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
          "aria-label": `${theme.mode === "light" ? "Light" : "Dark"} theme editor preview`,
        }),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        themeCompartment.of(editorTheme(theme)),
        fontCompartment.of(fontSizeTheme(fontSize)),
        wrapCompartment.of(wrapLines ? EditorView.lineWrapping : []),
      ],
    });
    const instance = new EditorView({ state, parent: host });
    view = instance;
    return () => {
      instance.destroy();
      if (view === instance) view = undefined;
    };
  });

  $effect(() => {
    view?.dispatch({
      effects: themeCompartment.reconfigure(editorTheme(theme)),
    });
  });

  $effect(() => {
    view?.dispatch({
      effects: fontCompartment.reconfigure(fontSizeTheme(fontSize)),
    });
  });

  $effect(() => {
    view?.dispatch({
      effects: wrapCompartment.reconfigure(
        wrapLines ? EditorView.lineWrapping : [],
      ),
    });
  });
</script>

<div bind:this={host} class={styles.editorPreview}></div>
