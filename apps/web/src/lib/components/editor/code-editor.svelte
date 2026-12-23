<script lang="ts">
  import {
    autocompletion,
    closeBrackets,
    closeBracketsKeymap,
    completionKeymap,
  } from "@codemirror/autocomplete";
  import { defaultKeymap, indentWithTab } from "@codemirror/commands";
  import {
    bracketMatching,
    foldGutter,
    foldKeymap,
    indentOnInput,
  } from "@codemirror/language";
  import { linter, lintGutter } from "@codemirror/lint";
  import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
  import {
    Compartment,
    EditorState,
    type Extension,
    StateEffect,
    type Text,
  } from "@codemirror/state";
  import {
    drawSelection,
    EditorView,
    highlightActiveLine,
    highlightActiveLineGutter,
    keymap,
    lineNumbers,
  } from "@codemirror/view";
  import { latex } from "@texfolia/codemirror-lang-latex";
  import { formatLatex, initTexFmt } from "@texfolia/fmt";
  import type { LintOptions } from "@texfolia/lint";
  import { onMount } from "svelte";
  import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";

  import type { CollabSession } from "#lib/editor/collab-session.ts";
  import { fileProfile } from "#lib/editor/file-profile.ts";
  import {
    keymapHistory,
    loadKeymapExtension,
  } from "#lib/editor/keymaps/extension.ts";
  import {
    emptyAnalysis,
    type FileDiagnostic,
    type LatexAnalysis,
  } from "#lib/editor/latex/analysis/analysis.ts";
  import { latexCompletion } from "#lib/editor/latex/analysis/completion.ts";
  import { toEditorDiagnostic } from "#lib/editor/latex/lint-diagnostics.ts";
  import { lintSource } from "#lib/editor/latex/linter.ts";
  import { cachedLatexMacros, mathPreview } from "#lib/editor/math/preview.ts";
  import {
    setSourceAnnotationsEffect,
    type SourceAnnotationResolver,
    sourceAnnotationsExtension,
    type SourceSelectionRange,
  } from "#lib/editor/source-annotations.ts";
  import { sourceExtensions } from "#lib/editor/source-extensions.ts";
  import { browserProseChecker } from "#lib/editor/spelling/checker.ts";
  import {
    personalDictionaryChanged,
    spellcheck,
  } from "#lib/editor/spelling/editor.ts";
  import type { SpellingSettings } from "#lib/editor/spelling/languages.ts";
  import { getThemeContext } from "#lib/editor/themes/theme-context.ts";
  import { editorTheme } from "#lib/editor/themes/theme-extensions.ts";

  import type { EditorActions } from "./editor-actions";
  import { createSourceSearchPanel } from "./source-search-panel.svelte.ts";

  export type EditorDiagnostic = {
    from: number;
    to: number;
    line: number;
    severity: "error" | "warning" | "info";
    message: string;
    source?: string;
  };

  let {
    filename,
    session,
    initialSelection,
    readOnly = false,
    vimMode = false,
    fontSize = 13.5,
    wrapLines = true,
    resolveAnnotations = null as SourceAnnotationResolver | null,
    projectPaths,
    projectAnalysis = null as LatexAnalysis | null,
    projectDiagnostics = [] as FileDiagnostic[],
    equationPreview = true,
    lintDelay = 150,
    lintRules,
    spelling = null,
    dictionary = [],
    onAddWord,
    onNotice,
    reveal = null as { line: number; seq: number } | null,
    onDiagnostics,
    onCursorChange,
    onSelectAnnotation,
    onLocate,
    onReview,
    onRegisterActions,
  }: {
    filename: string;
    session: CollabSession;
    initialSelection?: { anchor: number; head: number };
    readOnly?: boolean;
    vimMode?: boolean;
    fontSize?: number;
    wrapLines?: boolean;
    resolveAnnotations?: SourceAnnotationResolver | null;
    projectPaths: readonly string[];
    projectAnalysis?: LatexAnalysis | null;
    projectDiagnostics?: FileDiagnostic[];
    equationPreview?: boolean;
    lintDelay?: number;
    /** The project's `[lint.rules]`. */
    lintRules?: LintOptions["rules"];
    spelling?: SpellingSettings | null;
    /** Words the spelling checker accepts. */
    dictionary?: readonly string[];
    onAddWord?: (word: string) => void;
    onNotice?: (message: string) => void;
    reveal?: { line: number; seq: number } | null;
    onDiagnostics?: (diagnostics: EditorDiagnostic[]) => void;
    onCursorChange?: (line: number, col: number) => void;
    onSelectAnnotation?: (id: string) => void;
    onLocate?: (line: number) => void;
    onReview?: (
      kind: "comment" | "suggestion",
      range: SourceSelectionRange,
    ) => void;
    onRegisterActions?: (handlers: EditorActions | null) => void;
  } = $props();

  let host: HTMLDivElement | undefined = $state();
  let view: EditorView | null = null;

  const themeCtx = getThemeContext();

  const readOnlyComp = new Compartment();
  const vimComp = new Compartment();
  const prefsComp = new Compartment();
  const themeComp = new Compartment();
  const labelComp = new Compartment();
  const lintComp = new Compartment();
  const spellingComp = new Compartment();
  const previewComp = new Compartment();

  const profile = $derived(fileProfile(filename));
  const words = $derived(new Set(dictionary));
  const lintInputsChanged = StateEffect.define<void>();
  /** The text that `projectDiagnostics` were found in. */
  let analyzedDoc: Text | undefined;

  function lintExtension(delay: number): Extension {
    return linter(
      async (editorView) => {
        const { doc } = editorView.state;
        const own =
          profile.language === "latex"
            ? await lintSource(doc.toString(), lintRules).catch(() => [])
            : [];
        if (editorView.state.doc !== doc) return [];
        const editable = !editorView.state.readOnly;
        const found = [
          ...own.map((issue) => toEditorDiagnostic(doc, issue, editable)),
          ...projectDiagnostics.map((issue) =>
            toEditorDiagnostic(doc, issue, editable && analyzedDoc === doc),
          ),
        ];
        onDiagnostics?.(
          found.map(({ from, to, severity, message, source }) => ({
            from,
            to,
            line: doc.lineAt(from).number,
            severity: severity === "hint" ? "info" : severity,
            message,
            source,
          })),
        );
        return found;
      },
      {
        delay,
        needsRefresh: ({ transactions }) =>
          transactions.some(({ effects }) =>
            effects.some((effect) => effect.is(lintInputsChanged)),
          ),
      },
    );
  }

  function spellingExtension(
    settings: SpellingSettings | null,
    delay: number,
    canEdit: boolean,
  ): Extension {
    if (!settings || settings.language === "off" || !profile.spelling)
      return [];
    return spellcheck({
      language: settings.language,
      grammar: settings.grammar,
      checker: browserProseChecker(),
      delay,
      // Lowercase entries also accept capitalized and uppercase forms.
      isKnown: (word) => words.has(word) || words.has(word.toLowerCase()),
      addWord: canEdit ? onAddWord : undefined,
      onError: onNotice,
    });
  }

  function previewExtension(enabled: boolean): Extension {
    if (!enabled || profile.language !== "latex") return [];
    return mathPreview({
      getMacros: cachedLatexMacros(() => view?.state.doc.toString() ?? ""),
    });
  }

  function prefsExtension(size: number, wrap: boolean): Extension {
    return [
      EditorView.theme({
        "&": {
          height: "100%",
          fontSize: `${size}px`,
        },
        ".cm-scroller": {
          fontFamily:
            '"JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
          lineHeight: "1.6",
          overflow: "auto",
        },
      }),
      wrap ? EditorView.lineWrapping : [],
    ];
  }

  function currentSelectionRange(): SourceSelectionRange {
    if (!view) return { source: "", from: 0, to: 0 };
    const source = view.state.doc.toString();
    const sel = view.state.selection.main;
    const fromLine = view.state.doc.lineAt(sel.from);
    return {
      source,
      from: sel.from !== sel.to ? sel.from : fromLine.from,
      to: sel.from !== sel.to ? sel.to : fromLine.to,
    };
  }

  export function insertText(snippet: string) {
    if (!view || readOnly) return;
    const sel = view.state.selection.main;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: snippet },
      selection: { anchor: sel.from + snippet.length },
    });
    view.focus();
  }

  export async function formatDocument(): Promise<boolean> {
    if (!view || readOnly) return false;
    if (profile.language !== "latex") return false;
    const src = view.state.doc.toString();
    try {
      await initTexFmt();
      const result = await formatLatex(src);
      const formatted = result.output;
      if (!view || view.state.doc.toString() !== src) return false;
      if (formatted && formatted !== src) {
        view.dispatch({
          changes: { from: 0, to: src.length, insert: formatted },
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  export function jumpToLine(line: number) {
    if (!view) return;
    const clamped = Math.max(1, Math.min(line, view.state.doc.lines));
    const info = view.state.doc.line(clamped);
    view.dispatch({
      selection: { anchor: info.from, head: info.to },
      effects: EditorView.scrollIntoView(info.from, { y: "center" }),
    });
    view.focus();
  }

  export function sourceSelection() {
    return view?.state.selection.main;
  }

  onMount(() => {
    if (!host) return;
    const { ytext: text, undoManager: um, awareness } = session;

    const langExt: Extension[] = [];
    if (profile.language === "latex") {
      langExt.push(latex());
      langExt.push(
        autocompletion({
          activateOnTypingDelay: 0,
          interactionDelay: 0,
          override: [
            latexCompletion(
              () => projectAnalysis ?? emptyAnalysis,
              () => projectPaths,
            ),
          ],
        }),
      );
    } else {
      const resolved = sourceExtensions(filename, profile);
      langExt.push(resolved.language);
      langExt.push(autocompletion());
    }

    const state = EditorState.create({
      doc: text.toString(),
      selection: initialSelection && {
        anchor: Math.min(initialSelection.anchor, text.length),
        head: Math.min(initialSelection.head, text.length),
      },
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        foldGutter(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        search({ createPanel: createSourceSearchPanel }),
        themeComp.of(editorTheme(themeCtx.theme)),
        lintGutter(),
        lintComp.of(lintExtension(lintDelay)),
        spellingComp.of(spellingExtension(spelling, lintDelay, !readOnly)),
        previewComp.of(previewExtension(equationPreview)),
        keymapHistory.of({
          undo: () => {
            um.undo();
            return true;
          },
          redo: () => {
            um.redo();
            return true;
          },
        }),
        keymap.of([
          ...closeBracketsKeymap,
          ...yUndoManagerKeymap,
          ...searchKeymap,
          ...foldKeymap,
          ...completionKeymap,
          ...defaultKeymap,
          indentWithTab,
        ]),
        yCollab(text, awareness, { undoManager: um }),
        labelComp.of(
          EditorView.contentAttributes.of({
            "aria-label": `Source for ${filename}`,
          }),
        ),
        readOnlyComp.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
        vimComp.of([]),
        prefsComp.of(prefsExtension(fontSize, wrapLines)),
        langExt,
        sourceAnnotationsExtension({
          onSelect: (id) => onSelectAnnotation?.(id),
        }),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet || update.docChanged) {
            const head = update.state.selection.main.head;
            const lineInfo = update.state.doc.lineAt(head);
            onCursorChange?.(lineInfo.number, head - lineInfo.from + 1);
          }
        }),
      ],
    });

    view = new EditorView({ state, parent: host });
    if (resolveAnnotations) {
      view.dispatch({
        effects: setSourceAnnotationsEffect.of(resolveAnnotations),
      });
    }

    const actions: EditorActions = {
      find: {
        run: () => {
          if (view) openSearchPanel(view);
        },
      },
      insertText: (snippet: string) => {
        if (!view || readOnly) return;
        const sel = view.state.selection.main;
        view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: snippet },
          selection: { anchor: sel.from + snippet.length },
        });
        view.focus();
      },
      ...(profile.language === "latex" && !readOnly
        ? {
            format: {
              run: () => {
                formatDocument();
              },
            },
          }
        : {}),
      ...(profile.language === "latex" && onLocate
        ? {
            locate: {
              run: () => {
                if (!view) return;
                const line = view.state.doc.lineAt(
                  view.state.selection.main.head,
                ).number;
                onLocate(line);
              },
            },
          }
        : {}),
      ...(onReview
        ? {
            comment: {
              run: () => {
                onReview("comment", currentSelectionRange());
              },
            },
          }
        : {}),
      ...(!readOnly && onReview
        ? {
            suggest: {
              run: () => {
                onReview("suggestion", currentSelectionRange());
              },
            },
          }
        : {}),
    };
    onRegisterActions?.(actions);

    return () => {
      onRegisterActions?.(null);
      view?.destroy();
      view = null;
    };
  });

  $effect(() => {
    const resolved = themeCtx.theme;
    view?.dispatch({
      effects: themeComp.reconfigure(editorTheme(resolved)),
    });
  });

  $effect(() => {
    const isReadOnly = readOnly;
    view?.dispatch({
      effects: readOnlyComp.reconfigure([
        EditorState.readOnly.of(isReadOnly),
        EditorView.editable.of(!isReadOnly),
      ]),
    });
  });

  $effect(() => {
    const enabled = vimMode;
    let cancelled = false;
    if (!view) return;
    if (!enabled) {
      view.dispatch({ effects: vimComp.reconfigure([]) });
      return;
    }
    loadKeymapExtension("vim").then((ext) => {
      if (!cancelled && view) {
        view.dispatch({ effects: vimComp.reconfigure(ext) });
      }
    });
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    const size = fontSize;
    const wrap = wrapLines;
    view?.dispatch({
      effects: prefsComp.reconfigure(prefsExtension(size, wrap)),
    });
  });

  $effect(() => {
    const resolver = resolveAnnotations;
    if (!view) return;
    view.dispatch({
      effects: setSourceAnnotationsEffect.of(resolver),
    });
  });

  $effect(() => {
    const extension = lintExtension(lintDelay);
    view?.dispatch({ effects: lintComp.reconfigure(extension) });
  });

  $effect(() => {
    const extension = spellingExtension(spelling, lintDelay, !readOnly);
    view?.dispatch({ effects: spellingComp.reconfigure(extension) });
  });

  $effect(() => {
    const extension = previewExtension(equationPreview);
    view?.dispatch({ effects: previewComp.reconfigure(extension) });
  });

  $effect(() => {
    void words;
    view?.dispatch({ effects: personalDictionaryChanged.of() });
  });

  $effect(() => {
    void lintRules;
    view?.dispatch({ effects: lintInputsChanged.of() });
  });

  $effect(() => {
    void projectDiagnostics;
    if (!view) return;
    analyzedDoc = view.state.doc;
    view.dispatch({ effects: lintInputsChanged.of() });
  });

  $effect(() => {
    const label = `Source for ${filename}`;
    if (!view) return;
    view.dispatch({
      effects: labelComp.reconfigure(
        EditorView.contentAttributes.of({ "aria-label": label }),
      ),
    });
  });

  $effect(() => {
    if (reveal && view) {
      jumpToLine(reveal.line);
    }
  });
</script>

<div bind:this={host} class="h-full w-full overflow-hidden"></div>
