import {
  type Extension,
  Prec,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  EditorView,
  hoverTooltip,
  keymap,
  showTooltip,
  type Tooltip,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { isLintReady } from "@texfolia/lint";

import {
  extractLatexMacros,
  type LatexMacroMap,
  type MathRange,
  mathRangeAt,
} from "#lib/editor/math/math.ts";

import {
  getLoadedMathRenderer,
  type MathRenderResult,
  renderLatexMath,
  renderMathWithKatex,
} from "./renderer";

export type MathPreviewOptions = {
  /** Returns user-defined LaTeX macros from the project preamble and/or current file. */
  getMacros?: () => LatexMacroMap;
};

function isCommentedOut(source: string, index: number): boolean {
  const lineStart = source.lastIndexOf("\n", index - 1) + 1;
  for (let i = lineStart; i < index; i++) {
    const c = source.charCodeAt(i);
    if (c === 92) i++;
    else if (c === 37) return true;
  }
  return false;
}

function preambleOf(source: string): string {
  let pos = source.indexOf("\\begin{document}");
  while (pos !== -1) {
    if (!isCommentedOut(source, pos)) return source.slice(0, pos);
    pos = source.indexOf("\\begin{document}", pos + 16);
  }
  const match = /\\begin\s+\{document\}/.exec(source);
  if (match && !isCommentedOut(source, match.index)) {
    return source.slice(0, match.index);
  }
  return source;
}

export function cachedLatexMacros(
  getSource: () => string,
): () => LatexMacroMap {
  let cachedPreamble = "";
  let macros: LatexMacroMap = {};
  return () => {
    // The editor loads the parser; until then there are no macros.
    if (!isLintReady()) return macros;
    const preamble = preambleOf(getSource());
    if (preamble !== cachedPreamble) {
      cachedPreamble = preamble;
      macros = extractLatexMacros(preamble);
    }
    return macros;
  };
}

type CursorPreviewState = {
  range: MathRange;
  result: MathRenderResult | null;
} | null;

const setCursorPreview = StateEffect.define<CursorPreviewState>();
const dismissCursorPreview = StateEffect.define<void>();

const CURSOR_EDIT_DEBOUNCE_MS = 160;
const CURSOR_MOVE_DEBOUNCE_MS = 120;
const HOVER_DELAY_MS = 280;

function renderPreviewContent(
  container: HTMLElement,
  result: MathRenderResult | null,
) {
  container.replaceChildren();
  if (!result) {
    const loading = document.createElement("span");
    loading.className = "cm-mathPreviewStatus";
    loading.textContent = "Rendering equation…";
    container.appendChild(loading);
    return;
  }

  if (result.ok) {
    const formula = document.createElement("div");
    formula.className = "cm-mathPreviewFormula";
    // KaTeX runs with trust: false and produces sanitized HTML + MathML.
    formula.innerHTML = result.html;
    container.appendChild(formula);
    return;
  }

  const error = document.createElement("div");
  error.className = "cm-mathPreviewError";
  error.setAttribute("role", "status");
  error.textContent = result.error;
  container.appendChild(error);
}

function createPreviewDom(result: MathRenderResult | null): HTMLElement {
  const dom = document.createElement("div");
  dom.className = "cm-mathPreview";
  dom.setAttribute("aria-label", "Equation preview");
  renderPreviewContent(dom, result);
  return dom;
}

const cursorPreviewField = StateField.define<CursorPreviewState>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(dismissCursorPreview)) return null;
      if (effect.is(setCursorPreview)) return effect.value;
    }
    if (!value) return null;
    if (tr.docChanged) {
      const from = tr.changes.mapPos(value.range.from, 1);
      const to = tr.changes.mapPos(value.range.to, -1);
      if (from >= to) return null;
      return {
        ...value,
        range: { ...value.range, from, to },
      };
    }
    if (tr.selection) {
      const sel = tr.selection.main;
      if (
        !sel.empty ||
        sel.head <= value.range.from ||
        sel.head >= value.range.to
      ) {
        return null;
      }
    }
    return value;
  },
  provide: (field) =>
    showTooltip.from(field, (state): Tooltip | null => {
      if (!state) return null;
      return {
        pos: state.range.from,
        end: state.range.to,
        above: true,
        create() {
          const dom = createPreviewDom(state.result);
          let lastResult = state.result;
          return {
            dom,
            update(update) {
              const next = update.state.field(field);
              if (!next || next.result === lastResult) return;
              lastResult = next.result;
              renderPreviewContent(dom, next.result);
            },
          };
        },
      };
    }),
});

/**
 * Adds rendered LaTeX equation previews on hover and while the cursor is inside
 * an inline formula, display formula, or math environment.
 *
 * Rendering is lazy (KaTeX and its CSS/fonts load only when math is previewed)
 * and debounced so typing in large documents stays responsive. Source text is
 * never hidden or replaced, keeping equations accessible to screen readers.
 */
export function mathPreview(options: MathPreviewOptions = {}): Extension {
  const getMacros = options.getMacros;

  const cursorPlugin = ViewPlugin.fromClass(
    class {
      private timer: ReturnType<typeof setTimeout> | null = null;
      private requestId = 0;
      private dismissedRangeKey: string | null = null;

      constructor(private readonly view: EditorView) {}

      update(update: ViewUpdate) {
        for (const tr of update.transactions) {
          for (const effect of tr.effects) {
            if (effect.is(dismissCursorPreview)) {
              const range = this.currentCursorRange();
              this.dismissedRangeKey = range
                ? `${range.from}:${range.to}`
                : null;
              this.cancelPending();
              return;
            }
          }
        }

        if (
          !update.docChanged &&
          !update.selectionSet &&
          !update.focusChanged
        ) {
          return;
        }

        if (!this.view.hasFocus) {
          this.cancelPending();
          if (this.view.state.field(cursorPreviewField)) {
            this.dispatchState(null);
          }
          return;
        }

        // The formula under the cursor is found once typing or moving pauses,
        // not on every keystroke. The preview field already hides itself when
        // the cursor leaves the formula it shows.
        if (update.docChanged) {
          this.dismissedRangeKey = null;
        }

        const delay = update.docChanged
          ? CURSOR_EDIT_DEBOUNCE_MS
          : CURSOR_MOVE_DEBOUNCE_MS;
        this.scheduleRender(delay);
      }

      destroy() {
        this.cancelPending();
      }

      private currentCursorRange(): MathRange | null {
        const sel = this.view.state.selection.main;
        if (!sel.empty) return null;
        return mathRangeAt(this.view.state, sel.head, { strict: true });
      }

      private cancelPending() {
        if (this.timer !== null) {
          clearTimeout(this.timer);
          this.timer = null;
        }
        this.requestId++;
      }

      private dispatchState(next: CursorPreviewState) {
        queueMicrotask(() => {
          if (!this.view.dom.isConnected) return;
          this.view.dispatch({ effects: setCursorPreview.of(next) });
        });
      }

      private scheduleRender(delay: number) {
        this.cancelPending();
        const requestId = ++this.requestId;
        this.timer = setTimeout(() => {
          this.timer = null;
          if (!this.view.dom.isConnected || !this.view.hasFocus) return;
          const range = this.currentCursorRange();
          if (!range) {
            this.dismissedRangeKey = null;
            if (this.view.state.field(cursorPreviewField)) {
              this.view.dispatch({ effects: setCursorPreview.of(null) });
            }
            return;
          }
          // Escape hid this formula's preview until the text changes.
          if (this.dismissedRangeKey === `${range.from}:${range.to}`) return;

          const macros = getMacros?.();
          const loaded = getLoadedMathRenderer();
          if (loaded) {
            const result = renderMathWithKatex(loaded, range, macros);
            this.view.dispatch({
              effects: setCursorPreview.of({ range, result }),
            });
            return;
          }

          // Show loading state while KaTeX chunk is fetched on first use.
          this.view.dispatch({
            effects: setCursorPreview.of({ range, result: null }),
          });
          void renderLatexMath(range, macros).then((result) => {
            if (requestId !== this.requestId || !this.view.dom.isConnected) {
              return;
            }
            const latest = this.currentCursorRange();
            if (
              !latest ||
              latest.from !== range.from ||
              latest.to !== range.to
            ) {
              return;
            }
            this.view.dispatch({
              effects: setCursorPreview.of({ range: latest, result }),
            });
          });
        }, delay);
      }
    },
  );

  const hover = hoverTooltip(
    async (view, pos): Promise<Tooltip | null> => {
      const range = mathRangeAt(view.state, pos);
      if (!range) return null;

      // Avoid showing a duplicate tooltip when the cursor preview is already
      // displaying this exact formula.
      const activeCursor = view.state.field(cursorPreviewField, false);
      if (
        activeCursor &&
        activeCursor.range.from === range.from &&
        activeCursor.range.to === range.to
      ) {
        return null;
      }

      const macros = getMacros?.();
      const loaded = getLoadedMathRenderer();
      const result = loaded
        ? renderMathWithKatex(loaded, range, macros)
        : await renderLatexMath(range, macros);

      return {
        pos: range.from,
        end: range.to,
        above: true,
        create() {
          return { dom: createPreviewDom(result) };
        },
      };
    },
    { hoverTime: HOVER_DELAY_MS },
  );

  const escapeDismiss = Prec.high(
    keymap.of([
      {
        key: "Escape",
        run(view) {
          if (!view.state.field(cursorPreviewField, false)) return false;
          view.dispatch({ effects: dismissCursorPreview.of() });
          return true;
        },
      },
    ]),
  );

  const theme = EditorView.baseTheme({
    ".cm-tooltip:has(> .cm-mathPreview)": {
      backgroundColor: "var(--popover)",
      color: "var(--popover-foreground)",
      border: "1px solid var(--border)",
      borderRadius: "var(--radius-md, 6px)",
      boxShadow:
        "0 4px 16px color-mix(in oklch, var(--foreground) 12%, transparent)",
      padding: "0",
      overflow: "hidden",
    },
    ".cm-mathPreview": {
      color: "var(--popover-foreground)",
      padding: "8px 12px",
      maxWidth: "min(640px, calc(100vw - 32px))",
      maxHeight: "320px",
      overflowX: "auto",
      overflowY: "auto",
      fontFamily: "var(--font-sans)",
      fontSize: "14px",
      lineHeight: "1.4",
    },
    ".cm-mathPreviewFormula": {
      color: "var(--popover-foreground)",
    },
    ".cm-mathPreviewFormula .katex": {
      color: "inherit",
      fontSize: "1.05em",
    },
    ".cm-mathPreviewFormula .katex-display": {
      margin: "0.25em 0",
    },
    ".cm-mathPreviewStatus": {
      color: "var(--muted-foreground)",
      fontSize: "12px",
    },
    ".cm-mathPreviewError": {
      color: "var(--destructive)",
      fontFamily: "var(--font-mono)",
      fontSize: "12px",
      whiteSpace: "pre-wrap",
      wordBreak: "break-word",
    },
  });

  return [cursorPreviewField, cursorPlugin, hover, escapeDismiss, theme];
}
