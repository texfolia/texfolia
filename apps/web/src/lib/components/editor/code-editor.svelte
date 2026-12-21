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
  import { type Diagnostic, linter, lintGutter } from "@codemirror/lint";
  import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
  import { Compartment, EditorState, type Extension } from "@codemirror/state";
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
  import { initLint, isLintReady, lint as lintLatex } from "@texfolia/lint";
  import { onMount } from "svelte";
  import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";
  import type * as Y from "yjs";

  import { createCollabSession } from "#lib/editor/collab-session.ts";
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
  import { cachedLatexMacros, mathPreview } from "#lib/editor/math/preview.ts";
  import {
    setSourceAnnotationsEffect,
    type SourceAnnotationResolver,
    sourceAnnotationsExtension,
    type SourceSelectionRange,
  } from "#lib/editor/source-annotations.ts";
  import { sourceExtensions } from "#lib/editor/source-extensions.ts";
  import { getThemeContext } from "#lib/editor/themes/theme-context.ts";
  import { editorTheme } from "#lib/editor/themes/theme-extensions.ts";

  import type { EditorActions } from "./editor-actions";

  export type EditorDiagnostic = {
    from: number;
    to: number;
    line: number;
    severity: "error" | "warning" | "info";
    message: string;
    source?: string;
  };

  let {
    projectId,
    nodeId,
    filename,
    initialContent = "",
    readOnly = false,
    vimMode = false,
    fontSize = 13.5,
    wrapLines = true,
    userName = "Collaborator",
    userColor = "#3b82f6",
    resolveAnnotations = null as SourceAnnotationResolver | null,
    projectAnalysis = null as LatexAnalysis | null,
    projectDiagnostics = [] as FileDiagnostic[],
    reveal = null as { line: number; seq: number } | null,
    onChange,
    onDiagnostics,
    onCursorChange,
    onCollaboratorsChange,
    onSelectAnnotation,
    onLocate,
    onReview,
    onRegisterActions,
  }: {
    projectId: string;
    nodeId: string;
    filename: string;
    initialContent?: string;
    readOnly?: boolean;
    vimMode?: boolean;
    fontSize?: number;
    wrapLines?: boolean;
    userName?: string;
    userColor?: string;
    resolveAnnotations?: SourceAnnotationResolver | null;
    projectAnalysis?: LatexAnalysis | null;
    projectDiagnostics?: FileDiagnostic[];
    reveal?: { line: number; seq: number } | null;
    onChange?: (content: string) => void;
    onDiagnostics?: (diagnostics: EditorDiagnostic[]) => void;
    onCursorChange?: (line: number, col: number) => void;
    onCollaboratorsChange?: (
      collaborators: { name: string; color: string; line?: number }[],
    ) => void;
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
  let ytext: Y.Text | null = null;

  const themeCtx = getThemeContext();

  const readOnlyComp = new Compartment();
  const vimComp = new Compartment();
  const prefsComp = new Compartment();
  const themeComp = new Compartment();
  const labelComp = new Compartment();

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
    const profile = fileProfile(filename);
    if (profile.language !== "latex") return false;
    const src = view.state.doc.toString();
    try {
      await initTexFmt();
      const result = await formatLatex(src);
      const formatted = result.output;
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

  export function getContent(): string {
    return view?.state.doc.toString() ?? ytext?.toString() ?? initialContent;
  }

  onMount(() => {
    if (!host) return;

    const session = createCollabSession({
      projectId,
      nodeId,
      initialContent,
      userId: userName,
      userName,
      color: userColor,
      enabled: true,
      onPeersChange: (peers) => {
        onCollaboratorsChange?.(
          peers.map((p) => ({ name: p.name, color: p.color })),
        );
      },
      onTextChange: (content, isLocal) => {
        if (isLocal) onChange?.(content);
      },
    });
    const text = session.ytext;
    ytext = text;
    const um = session.undoManager;
    const awareness = session.awareness;

    const profile = fileProfile(filename);

    const texLinter = linter(
      async (editorView) => {
        const diags: Diagnostic[] = [];
        const reported: EditorDiagnostic[] = [];
        const src = editorView.state.doc.toString();
        if (profile.language === "latex") {
          if (!isLintReady()) {
            await initLint().catch(() => {});
          }
          if (isLintReady()) {
            const issues = lintLatex(src);
            for (const issue of issues) {
              const lineNum = Math.max(
                1,
                Math.min(issue.line, editorView.state.doc.lines),
              );
              const lineObj = editorView.state.doc.line(lineNum);
              const from = Math.min(
                lineObj.from + Math.max(0, (issue.column ?? 1) - 1),
                lineObj.to,
              );
              const to = Math.min(lineObj.to, Math.max(from + 1, from));
              const sev: "error" | "warning" | "info" =
                issue.severity === "error"
                  ? "error"
                  : issue.severity === "warning"
                    ? "warning"
                    : "info";
              diags.push({
                from,
                to,
                severity: sev,
                message: issue.message,
                source: issue.code,
              });
              reported.push({
                from,
                to,
                line: lineNum,
                severity: sev,
                message: issue.message,
                source: issue.code,
              });
            }
          }
        }
        for (const pd of projectDiagnostics) {
          const lineNum = Math.max(
            1,
            Math.min(pd.line, editorView.state.doc.lines),
          );
          const lineObj = editorView.state.doc.line(lineNum);
          const from = Math.min(
            lineObj.from + Math.max(0, (pd.column ?? 1) - 1),
            lineObj.to,
          );
          const to = Math.min(lineObj.to, Math.max(from + 1, from));
          const sev: "error" | "warning" | "info" =
            pd.severity === "error"
              ? "error"
              : pd.severity === "warning"
                ? "warning"
                : "info";
          diags.push({
            from,
            to,
            severity: sev,
            message: pd.message,
            source: pd.code,
          });
          reported.push({
            from,
            to,
            line: lineNum,
            severity: sev,
            message: pd.message,
            source: pd.code,
          });
        }
        onDiagnostics?.(reported);
        return diags;
      },
      { delay: 250 },
    );

    const langExt: Extension[] = [];
    if (profile.language === "latex") {
      const macros = cachedLatexMacros(() => view?.state.doc.toString() ?? "");
      langExt.push(latex());
      langExt.push(mathPreview({ getMacros: macros }));
      langExt.push(
        autocompletion({
          override: [
            latexCompletion(() => projectAnalysis ?? emptyAnalysis, [filename]),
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
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        foldGutter(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        search(),
        themeComp.of(editorTheme(themeCtx.theme)),
        lintGutter(),
        texLinter,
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
      session.destroy();
      ytext = null;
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
