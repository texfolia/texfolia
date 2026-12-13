import {
  defaultKeymap,
  indentWithTab,
  isolateHistory,
} from "@codemirror/commands";
import { bracketMatching, indentUnit } from "@codemirror/language";
import { openLintPanel } from "@codemirror/lint";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import {
  isLatexFilename,
  languageForFilename,
} from "@texfolia/codemirror-lang-latex";
import { Button } from "@ui-sdk/solid/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
} from "solid-js";
import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";

import {
  createCommentAnchor,
  resolveCommentAnchor,
  type CommentAnchor,
} from "#/features/collaboration/comments/anchor";
import { commentQuote } from "#/features/collaboration/comments/project-comments.schema";
import type { CollaborativeFile } from "#/features/collaboration/file";
import {
  keymapHistory,
  loadedKeymapExtension,
  loadKeymapExtension,
} from "#/features/editor/keymaps/extension";
import type { FileDiagnostic } from "#/features/editor/latex/analysis/analysis";
import {
  defaultFormatSettings,
  withFmtConfig,
} from "#/features/editor/latex/format";
import { cachedLatexMacros, mathPreview } from "#/features/editor/math/preview";
import {
  searchLatexSymbols,
  type LatexSymbol,
} from "#/features/editor/symbols/catalog";
import {
  addLatexPackage,
  insertLatexSymbol,
} from "#/features/editor/symbols/symbols";
import { selectedTheme } from "#/features/editor/themes/appearance";
import { editorTheme } from "#/features/editor/themes/theme-extensions";
import { resolveTheme } from "#/features/editor/themes/themes";
import type { CommentSelection } from "#/features/projects/comments";
import type { MemberProject } from "#/features/projects/load";
import { resolveSpelling } from "#/features/settings/settings-catalog";
import type { AccountSettingsStore } from "#/features/settings/settings.functions";
import {
  addPersonalWord,
  personalDictionaryHas,
} from "#/features/settings/settings.schema";

export type SourceReveal =
  | { kind: "comment"; anchor: CommentAnchor }
  | { kind: "line"; line: number };

export function SourceEditor(props: {
  file: CollaborativeFile;
  path: string;
  preferences: AccountSettingsStore;
  onError: (message: string) => void;
  onComment?: (selection: Omit<CommentSelection, "nodeId">) => void;
  reveal?: SourceReveal;
  onLocate?: (line: number) => void;
  toolchain: MemberProject["toolchain"];
  problems: readonly FileDiagnostic[];
}) {
  let container: HTMLDivElement | undefined;
  let view: EditorView | undefined;
  let revealed: SourceReveal | undefined;
  let refreshLint: (() => void) | undefined;
  let applySpelling: (() => void) | undefined;
  const [hasSelection, setHasSelection] = createSignal(false);
  const [editable, setEditable] = createSignal(false);
  const [formatting, setFormatting] = createSignal(false);
  const [symbolsOpen, setSymbolsOpen] = createSignal(false);
  const [symbolQuery, setSymbolQuery] = createSignal("");
  const latex = isLatexFilename(props.path);
  const proseLatex = /\.(?:tex|ltx)$/i.test(props.path);
  const formatSettings = () =>
    withFmtConfig(defaultFormatSettings, props.toolchain?.fmt);
  const matchingSymbols = createMemo(() =>
    searchLatexSymbols(symbolQuery()).slice(0, 48),
  );

  function format() {
    const editor = view;
    if (!editor || editor.state.readOnly || formatting() || !latex) return;
    const source = editor.state.doc;
    setFormatting(true);
    void import("#/features/editor/latex/formatter")
      .then(({ browserLatexFormatter }) =>
        browserLatexFormatter()(source.toString(), formatSettings()),
      )
      .then((changes) => {
        if (view !== editor || editor.state.readOnly) return;
        if (source !== editor.state.doc) {
          props.onError("The document changed while formatting. Try again.");
          return;
        }
        if (changes.length)
          editor.dispatch({
            changes,
            annotations: isolateHistory.of("full"),
            userEvent: "input.format",
          });
      })
      .catch((error: unknown) => {
        if (view === editor)
          props.onError(
            error instanceof Error ? error.message : "Could not format LaTeX.",
          );
      })
      .finally(() => {
        if (view === editor) setFormatting(false);
      });
  }

  function insertSymbol(symbol: LatexSymbol) {
    const editor = view;
    if (!editor || editor.state.readOnly) return;
    insertLatexSymbol(symbol)(editor);
    if (symbol.package) addLatexPackage(symbol.package)(editor);
    setSymbolsOpen(false);
    editor.focus();
  }

  function reveal(target: SourceReveal | undefined) {
    if (!view || !target || target === revealed) return;
    const range =
      target.kind === "comment"
        ? resolveCommentAnchor(props.file.text, target.anchor)
        : view.state.doc.line(
            Math.min(Math.max(1, target.line), view.state.doc.lines),
          );
    if (!range) return;
    revealed = target;
    view.dispatch({
      selection: { anchor: range.from, head: range.to },
      scrollIntoView: true,
    });
    if (target.kind === "line") view.focus();
  }

  createEffect(() => props.reveal, reveal);
  createEffect(
    () => ({
      spelling: props.toolchain?.spelling,
      rules: props.toolchain?.lint?.rules,
    }),
    () => {
      applySpelling?.();
      refreshLint?.();
    },
  );
  createEffect(
    () => props.problems,
    () => refreshLint?.(),
  );

  function comment() {
    const selection = view?.state.selection.main;
    if (!selection || selection.empty || !props.onComment) return;
    const { from, to } = selection;
    props.onComment({
      ...createCommentAnchor(props.file.text, from, to),
      quote: commentQuote(props.file.text.toString().slice(from, to)),
    });
  }

  onSettled(() => {
    const parent = container;
    if (!parent) return;
    const file = props.file;
    const compartment = new Compartment();
    const preferences = new Compartment();
    const themeCompartment = new Compartment();
    const mathCompartment = new Compartment();
    const spellingCompartment = new Compartment();
    const modalKeys = new Compartment();
    const languageExtension = new Compartment();
    const colorQuery = window.matchMedia("(prefers-color-scheme: dark)");
    let unsubscribePreferences: (() => void) | undefined;
    let notifyDictionary: (() => void) | undefined;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    const readMacros = cachedLatexMacros(
      () => view?.state.doc.toString() ?? "",
    );

    function editorPreferences() {
      const { fontSize, wrapLines } = props.preferences.get().editor;
      return [
        EditorView.theme({ "&": { fontSize: `${fontSize}px` } }),
        ...(wrapLines ? [EditorView.lineWrapping] : []),
      ];
    }

    function activeTheme() {
      const { selection } = props.preferences.get().appearance;
      return editorTheme(
        resolveTheme(selectedTheme(selection, colorQuery.matches)),
      );
    }

    function activeMathPreview() {
      if (!latex || !props.preferences.get().editor.equationPreview) return [];
      return mathPreview({ getMacros: readMacros });
    }

    const writable = () => [
      EditorState.readOnly.of(!file.getStatus().canWrite),
      EditorView.editable.of(file.getStatus().canWrite),
    ];

    function updateKeymap(editor: EditorView) {
      const preference = props.preferences.get().editor.keymap;
      const active = loadedKeymapExtension(preference);
      if (active) editor.dispatch({ effects: modalKeys.reconfigure(active) });
      else {
        editor.dispatch({ effects: modalKeys.reconfigure([]) });
        void loadKeymapExtension(preference).then(
          (extension) => {
            if (
              view === editor &&
              props.preferences.get().editor.keymap === preference
            )
              editor.dispatch({ effects: modalKeys.reconfigure(extension) });
          },
          () => {
            if (view === editor)
              props.onError("Could not load the editor keymap.");
          },
        );
      }
    }

    const onColorSchemeChange = () => {
      if (view)
        view.dispatch({ effects: themeCompartment.reconfigure(activeTheme()) });
    };
    colorQuery.addEventListener("change", onColorSchemeChange);

    void file
      .whenReady()
      .then(() => {
        const language = languageForFilename(props.path);
        if (cancelled) return;
        view = new EditorView({
          parent,
          doc: file.text.toString(),
          extensions: [
            lineNumbers(),
            drawSelection(),
            search(),
            indentUnit.of(" ".repeat(formatSettings().indent)),
            keymapHistory.of({
              undo: () => file.undoManager.undo(),
              redo: () => file.undoManager.redo(),
            }),
            modalKeys.of([]),
            Prec.high(
              keymap.of([
                {
                  key: "Alt-Shift-f",
                  run: () => {
                    if (!latex || !editable()) return false;
                    format();
                    return true;
                  },
                },
              ]),
            ),
            keymap.of([
              ...searchKeymap,
              ...yUndoManagerKeymap,
              indentWithTab,
              ...defaultKeymap,
            ]),
            bracketMatching(),
            themeCompartment.of(activeTheme()),
            EditorView.contentAttributes.of({
              "aria-label": `Source for ${props.path}`,
            }),
            EditorView.updateListener.of(({ state, selectionSet }) => {
              if (selectionSet) setHasSelection(!state.selection.main.empty);
            }),
            preferences.of(editorPreferences()),
            mathCompartment.of(activeMathPreview()),
            spellingCompartment.of([]),
            compartment.of(writable()),
            yCollab(file.text, file.awareness, {
              undoManager: file.undoManager,
            }),
            languageExtension.of(language ?? []),
          ],
        });
        const editor = view;
        setEditable(file.getStatus().canWrite);
        updateKeymap(editor);
        if (latex)
          void import("#/features/editor/latex/language").then(
            ({ editorLanguage, projectProblemsChanged }) => {
              if (view !== editor) return;
              refreshLint = () =>
                editor.dispatch({ effects: projectProblemsChanged.of() });
              editor.dispatch({
                effects: languageExtension.reconfigure(
                  editorLanguage({
                    filename: props.path,
                    getProblems: () => props.problems,
                    getLintRules: () => props.toolchain?.lint?.rules,
                    getLintDelay: () =>
                      props.preferences.get().editor.lintDelay,
                    publishSyntax: () => {},
                  }),
                ),
              });
            },
            () => {
              if (view === editor)
                props.onError("Could not load LaTeX diagnostics.");
            },
          );
        let appliedSpelling = "";
        applySpelling = () => {
          const { language, grammar } = resolveSpelling(
            props.toolchain?.spelling,
            props.preferences.get().spelling,
          );
          const applied = `${language}:${grammar}`;
          if (!proseLatex || applied === appliedSpelling) return;
          appliedSpelling = applied;
          if (language === "off") {
            notifyDictionary = undefined;
            editor.dispatch({ effects: spellingCompartment.reconfigure([]) });
            return;
          }
          void Promise.all([
            import("#/features/editor/spelling/checker"),
            import("#/features/editor/spelling/editor"),
          ]).then(
            ([
              { browserProseChecker },
              { personalDictionaryChanged, spellcheck },
            ]) => {
              if (view !== editor || appliedSpelling !== applied) return;
              notifyDictionary = () =>
                editor.dispatch({ effects: personalDictionaryChanged.of() });
              editor.dispatch({
                effects: spellingCompartment.reconfigure(
                  spellcheck({
                    language,
                    grammar,
                    checker: browserProseChecker(),
                    isKnown: (word) =>
                      personalDictionaryHas(
                        new Set(props.preferences.get().spelling.words),
                        word,
                      ),
                    addWord: (word) => {
                      const current = props.preferences.saved();
                      void props.preferences.save({
                        ...current,
                        spelling: {
                          ...current.spelling,
                          words: addPersonalWord(current.spelling.words, word),
                        },
                      });
                    },
                    onError: props.onError,
                  }),
                ),
              });
            },
            () => {
              if (view === editor)
                props.onError("Could not load spell checking.");
            },
          );
        };
        applySpelling();
        let lastWords = props.preferences.get().spelling.words;
        unsubscribePreferences = props.preferences.subscribe(() => {
          editor.dispatch({
            effects: [
              preferences.reconfigure(editorPreferences()),
              themeCompartment.reconfigure(activeTheme()),
              mathCompartment.reconfigure(activeMathPreview()),
            ],
          });
          updateKeymap(editor);
          applySpelling?.();
          const nextWords = props.preferences.get().spelling.words;
          if (nextWords !== lastWords) {
            lastWords = nextWords;
            notifyDictionary?.();
          }
        });
        unsubscribe = file.subscribe(() => {
          setEditable(file.getStatus().canWrite);
          view?.dispatch({ effects: compartment.reconfigure(writable()) });
          reveal(props.reveal);
        });
        reveal(props.reveal);
      })
      .catch((error: unknown) => {
        if (!cancelled)
          props.onError(
            error instanceof Error
              ? error.message
              : "Could not open the editor.",
          );
      });

    return () => {
      cancelled = true;
      colorQuery.removeEventListener("change", onColorSchemeChange);
      unsubscribePreferences?.();
      unsubscribe?.();
      view?.destroy();
      view = undefined;
      refreshLint = undefined;
      applySpelling = undefined;
      notifyDictionary = undefined;
    };
  });

  return (
    <div class="flex h-full min-h-0 flex-col">
      <div class="border-divider flex flex-wrap gap-2 border-b p-2">
        <Button
          class="secondary"
          onClick={() => {
            if (view) openSearchPanel(view);
          }}
        >
          Find
        </Button>
        <Show when={props.onComment}>
          <Button
            class="secondary"
            disabled={!hasSelection()}
            onClick={comment}
          >
            Comment on selection
          </Button>
        </Show>
        <Show when={latex}>
          <Button
            class="secondary"
            disabled={!editable() || formatting()}
            onClick={format}
          >
            Format document
          </Button>
          <Button
            class="secondary"
            onClick={() => {
              if (view) openLintPanel(view);
            }}
          >
            Problems
          </Button>
          <Dialog
            open={symbolsOpen()}
            onOpenChange={(next) => setSymbolsOpen(next)}
          >
            <DialogTrigger class="secondary" disabled={!editable()}>
              Symbols
            </DialogTrigger>
            <DialogBackdrop />
            <DialogContent>
              <DialogTitle class="text-xl font-semibold">
                Insert LaTeX symbol
              </DialogTitle>
              <Field class="mt-3 grid gap-1">
                <FieldLabel>Search symbols</FieldLabel>
                <Input
                  class="input"
                  value={symbolQuery()}
                  onInput={(event) => setSymbolQuery(event.currentTarget.value)}
                  placeholder="alpha, sum, arrow…"
                />
              </Field>
              <ul
                class="mt-3 grid max-h-64 grid-cols-2 gap-2 overflow-auto text-sm sm:grid-cols-3"
                aria-label="Matching symbols"
              >
                <For
                  each={matchingSymbols()}
                  fallback={<li class="col-span-full">No matching symbols.</li>}
                >
                  {(symbol) => (
                    <li>
                      <Button
                        class="secondary flex w-full items-center justify-between gap-2 text-left"
                        onClick={() => insertSymbol(symbol)}
                      >
                        <span class="truncate">{symbol.name}</span>
                        <code class="text-xs">{symbol.command}</code>
                      </Button>
                    </li>
                  )}
                </For>
              </ul>
              <DialogClose class="secondary mt-4">Close</DialogClose>
            </DialogContent>
          </Dialog>
          <Show when={props.onLocate}>
            <Button
              class="secondary"
              onClick={() => {
                if (view)
                  props.onLocate?.(
                    view.state.doc.lineAt(view.state.selection.main.head)
                      .number,
                  );
              }}
            >
              Show in PDF
            </Button>
          </Show>
        </Show>
      </div>
      <div
        class="editor-host min-h-0 flex-1"
        ref={(element) => {
          container = element;
        }}
      />
    </div>
  );
}
