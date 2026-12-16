import type { CompletionSource } from "@codemirror/autocomplete";
import { defaultKeymap, isolateHistory } from "@codemirror/commands";
import { bracketMatching, indentUnit } from "@codemirror/language";
import { setDiagnostics } from "@codemirror/lint";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import {
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  EditorView,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import {
  AlignLeft,
  CircleAlert,
  FileOutput,
  FilePenLine,
  MessageSquarePlus,
  Omega,
  Search,
} from "@lucide/solid";
import { toCodeMirrorDiagnostic } from "@texfolia/codemirror-lang-latex";
import { CONFIG_FILENAME } from "@texfolia/latex";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Toolbar, ToolbarButton } from "@ui-sdk/solid/toolbar";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
} from "solid-js";
import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";

import { Button } from "~/components/ui/button";
import { DockPanelTools } from "~/components/ui/dock/dock";
import { Input } from "~/components/ui/input";
import type { MemberProject } from "~/data/projects/load";
import type { CollaborativeFile } from "~/lib/collaboration/file";
import { createAnchor } from "~/lib/comments/anchor";
import type { FileProfile } from "~/lib/editor/file-profile";
import {
  keymapHistory,
  loadedKeymapExtension,
  loadKeymapExtension,
} from "~/lib/editor/keymaps/extension";
import type { FileDiagnostic } from "~/lib/editor/latex/analysis/analysis";
import {
  defaultFormatSettings,
  withFmtConfig,
} from "~/lib/editor/latex/format";
import { cachedLatexMacros, mathPreview } from "~/lib/editor/math/preview";
import {
  reviewDecorationsExtension,
  setReviewThreadsEffect,
} from "~/lib/editor/review-decorations";
import { sourceExtensions } from "~/lib/editor/source-extensions";
import {
  searchLatexSymbols,
  type LatexSymbol,
} from "~/lib/editor/symbols/catalog";
import {
  addLatexPackage,
  insertLatexSymbol,
} from "~/lib/editor/symbols/symbols";
import { editorTheme } from "~/lib/editor/themes/theme-extensions";
import { resolveSpelling } from "~/lib/settings/settings-catalog";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";
import {
  addPersonalWord,
  personalDictionaryHas,
} from "~/lib/settings/settings.schema";
import { useProject } from "~/providers/project-provider";
import { useTheme } from "~/providers/theme-provider";

import workspace from "~/styles/workspace.module.css";

export type SourceReveal = { kind: "line"; line: number };

export function SourceEditor(props: {
  file: CollaborativeFile;
  savedText?: string;
  path: string;
  profile: FileProfile;
  completion: CompletionSource;
  onProblems: () => void;
  publishSyntax: (items: FileDiagnostic[] | undefined) => void;
  preferences: AccountSettingsStore;
  onError: (message: string) => void;
  reveal?: SourceReveal;
  onLocate?: (line: number) => void;
  toolchain: MemberProject["toolchain"];
  problems: readonly FileDiagnostic[];
}) {
  const [opening, setOpening] = createSignal(true);
  const [openError, setOpenError] = createSignal("");
  let container: HTMLDivElement | undefined;
  let view: EditorView | undefined;
  const { theme } = useTheme();
  const project = useProject();
  const themeCompartment = new Compartment();
  createEffect(theme, (value) => {
    view?.dispatch({
      effects: themeCompartment.reconfigure(editorTheme(value)),
    });
  });
  let revealed: SourceReveal | undefined;
  let refreshLint: (() => void) | undefined;
  let applySpelling: (() => void) | undefined;
  const [editable, setEditable] = createSignal(false);
  const [formatting, setFormatting] = createSignal(false);
  const [symbolsOpen, setSymbolsOpen] = createSignal(false);
  const [symbolQuery, setSymbolQuery] = createSignal("");
  const { latex, spelling: proseLatex } = props.profile;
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
    void import("~/lib/editor/latex/formatter")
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
    if (
      !view ||
      !props.file.getStatus().ready ||
      !target ||
      target === revealed
    )
      return;
    const range = view.state.doc.line(
      Math.min(Math.max(1, target.line), view.state.doc.lines),
    );
    revealed = target;
    view.dispatch({
      selection: { anchor: range.from, head: range.to },
      scrollIntoView: true,
    });
    view.focus();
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

  const fileReviewThreads = createMemo(() =>
    project
      .reviewThreads()
      .filter((t) => t.nodeId === props.file.nodeId && t.status === "open"),
  );

  function captureSelectionAnchor(fallbackToLine: boolean) {
    if (!view) return undefined;
    const doc = view.state.doc.toString();
    const { from, to } = view.state.selection.main;
    if (from !== to) return createAnchor(doc, from, to);
    if (!fallbackToLine) return undefined;
    const line = view.state.doc.lineAt(from);
    return line.from < line.to
      ? createAnchor(doc, line.from, line.to)
      : undefined;
  }

  createEffect(
    () => ({
      threads: fileReviewThreads(),
      selectedId: project.selectedReviewThreadId(),
    }),
    (value) => {
      view?.dispatch({
        effects: setReviewThreadsEffect.of(value),
      });
    },
  );

  onSettled(() => {
    const parent = container;
    if (!parent) return;
    const file = props.file;
    const compartment = new Compartment();
    const preferences = new Compartment();
    const mathCompartment = new Compartment();
    const spellingCompartment = new Compartment();
    const modalKeys = new Compartment();
    const languageExtension = new Compartment();
    let unsubscribePreferences: (() => void) | undefined;
    let notifyDictionary: (() => void) | undefined;
    let cancelled = false;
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

    function activeMathPreview() {
      if (!latex || !props.preferences.get().editor.equationPreview) return [];
      return mathPreview({ getMacros: readMacros });
    }

    const writable = () => {
      const { ready, canWrite } = file.getStatus();
      return [
        EditorState.readOnly.of(!ready || !canWrite),
        EditorView.editable.of(ready && canWrite),
      ];
    };
    const collaboration = new Compartment();
    const sync = () =>
      yCollab(file.text, file.awareness, { undoManager: file.undoManager });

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

    let attached = false;
    function mount(doc: string) {
      attached = file.getStatus().ready;
      const { language, extensions } = sourceExtensions(
        props.path,
        props.profile,
        () => {
          if (!editable()) return false;
          format();
          return true;
        },
      );
      if (cancelled) return;
      view = new EditorView({
        parent,
        doc,
        extensions: [
          lineNumbers(),
          drawSelection(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          ...extensions,
          search(),
          indentUnit.of(" ".repeat(formatSettings().indent)),
          keymapHistory.of({
            undo: () => file.undoManager.undo(),
            redo: () => file.undoManager.redo(),
          }),
          modalKeys.of([]),
          keymap.of([...searchKeymap, ...yUndoManagerKeymap, ...defaultKeymap]),
          bracketMatching(),
          themeCompartment.of(editorTheme(theme())),
          EditorView.contentAttributes.of({
            "aria-label": `Source for ${props.path}`,
            tabindex: "0",
          }),
          preferences.of(editorPreferences()),
          mathCompartment.of(activeMathPreview()),
          spellingCompartment.of([]),
          compartment.of(writable()),
          collaboration.of(attached ? sync() : []),
          languageExtension.of(language),
          reviewDecorationsExtension({
            onSelect: (id) => project.selectReviewThread(id),
          }),
        ],
      });
      const editor = view;
      editor.dispatch({
        effects: setReviewThreadsEffect.of({
          threads: fileReviewThreads(),
          selectedId: project.selectedReviewThreadId(),
        }),
      });
      setOpening(false);
      if (props.path === CONFIG_FILENAME) {
        refreshLint = () =>
          editor.dispatch(
            setDiagnostics(
              editor.state,
              props.problems.map((item) =>
                toCodeMirrorDiagnostic(editor.state, item),
              ),
            ),
          );
        refreshLint();
      }
      setEditable(attached && file.getStatus().canWrite);
      updateKeymap(editor);
      if (latex)
        void import("~/lib/editor/latex/language").then(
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
                  getLintDelay: () => props.preferences.get().editor.lintDelay,
                  completion: (context) => props.completion(context),
                  publishSyntax: (items) => props.publishSyntax(items),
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
          import("~/lib/editor/spelling/checker"),
          import("~/lib/editor/spelling/editor"),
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
                    const current = props.preferences.get();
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
    }

    function updateDocument() {
      if (cancelled) return;
      const { ready, canWrite, error } = file.getStatus();
      setOpenError(error);
      setOpening(!ready && props.savedText === undefined && !error);
      if (!view) {
        const text = ready ? file.text.toString() : props.savedText;
        if (text === undefined) return;
        mount(text);
      } else if (ready && !attached) {
        // Reconcile the snapshot before attaching Yjs so it never becomes a local edit.
        const text = file.text.toString();
        if (text !== view.state.doc.toString())
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: text },
          });
        attached = true;
        view.dispatch({
          effects: [
            collaboration.reconfigure(sync()),
            compartment.reconfigure(writable()),
          ],
        });
      } else if (attached && editable() !== canWrite) {
        view.dispatch({ effects: compartment.reconfigure(writable()) });
      }
      setEditable(ready && canWrite);
      if (ready) reveal(props.reveal);
    }
    const unsubscribe = file.subscribe(updateDocument);
    queueMicrotask(updateDocument);

    return () => {
      cancelled = true;
      unsubscribePreferences?.();
      unsubscribe();
      view?.destroy();
      if (latex) props.publishSyntax(undefined);
      view = undefined;
      refreshLint = undefined;
      applySpelling = undefined;
      notifyDictionary = undefined;
    };
  });

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <DockPanelTools>
        <Toolbar class={workspace.fileTools} aria-label="Source tools">
          <ToolbarButton
            title="Find"
            aria-label="Find"
            onClick={() => {
              if (view) openSearchPanel(view);
            }}
          >
            <Search aria-hidden="true" />
            <span>Find</span>
          </ToolbarButton>
          <Show when={project.state.canReview}>
            <ToolbarButton
              title="Add review comment"
              aria-label="Add review comment"
              onClick={() =>
                project.startReviewDraft({
                  nodeId: props.file.nodeId,
                  path: props.path,
                  kind: "comment",
                  anchor: captureSelectionAnchor(false),
                })
              }
            >
              <MessageSquarePlus aria-hidden="true" />
              <span>Comment</span>
            </ToolbarButton>
            <ToolbarButton
              title="Propose text suggestion"
              aria-label="Propose text suggestion"
              onClick={() =>
                project.startReviewDraft({
                  nodeId: props.file.nodeId,
                  path: props.path,
                  kind: "suggestion",
                  anchor: captureSelectionAnchor(true),
                })
              }
            >
              <FilePenLine aria-hidden="true" />
              <span>Suggest</span>
            </ToolbarButton>
          </Show>
          <Show when={latex}>
            <ToolbarButton
              title="Format document"
              aria-label="Format document"
              disabled={!editable() || formatting()}
              onClick={format}
            >
              <AlignLeft aria-hidden="true" />
              <span>Format</span>
            </ToolbarButton>
            <ToolbarButton
              title="Problems"
              aria-label="Problems"
              onClick={props.onProblems}
            >
              <CircleAlert aria-hidden="true" />
              <span>Problems</span>
            </ToolbarButton>
            <Dialog
              open={symbolsOpen()}
              onOpenChange={(next) => setSymbolsOpen(next)}
            >
              <DialogTrigger
                title="Symbols"
                aria-label="Symbols"
                disabled={!editable()}
              >
                <Omega aria-hidden="true" />
                <span>Symbols</span>
              </DialogTrigger>
              <DialogBackdrop />
              <DialogContent>
                <DialogTitle class="text-xl font-semibold">
                  Insert LaTeX symbol
                </DialogTitle>
                <Field class="mt-3 grid gap-1">
                  <FieldLabel>Search symbols</FieldLabel>
                  <Input
                    value={symbolQuery()}
                    onInput={(event) =>
                      setSymbolQuery(event.currentTarget.value)
                    }
                    placeholder="alpha, sum, arrow…"
                  />
                </Field>
                <ul
                  class="mt-3 grid max-h-64 grid-cols-2 gap-2 overflow-auto text-sm sm:grid-cols-3"
                  aria-label="Matching symbols"
                >
                  <For
                    each={matchingSymbols()}
                    fallback={
                      <li class="col-span-full">No matching symbols.</li>
                    }
                  >
                    {(symbol) => (
                      <li>
                        <Button
                          variant="outline"
                          class="flex w-full items-center justify-between gap-2 text-left"
                          onClick={() => insertSymbol(symbol)}
                        >
                          <span class="truncate">{symbol.name}</span>
                          <code class="text-xs">{symbol.command}</code>
                        </Button>
                      </li>
                    )}
                  </For>
                </ul>
                <DialogClose class="mt-4">Close</DialogClose>
              </DialogContent>
            </Dialog>
            <Show when={props.onLocate}>
              <ToolbarButton
                title="Show in PDF"
                aria-label="Show in PDF"
                onClick={() => {
                  if (view)
                    props.onLocate?.(
                      view.state.doc.lineAt(view.state.selection.main.head)
                        .number,
                    );
                }}
              >
                <FileOutput aria-hidden="true" />
                <span>Show in PDF</span>
              </ToolbarButton>
            </Show>
          </Show>
        </Toolbar>
      </DockPanelTools>
      <Show when={opening()}>
        <p role="status" class="p-3 text-sm">
          Loading {props.path}…
        </p>
      </Show>
      <Show when={openError()}>
        <p role="alert" class="p-3 text-sm">
          {openError()}
        </p>
      </Show>
      <div
        class="min-h-0 flex-1"
        ref={(element) => {
          container = element;
        }}
      />
    </div>
  );
}
