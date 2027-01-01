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
import type { LintOptions } from "@texfolia/lint";
import {
  type Ref,
  type RefObject,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";

import type { CollabSession } from "#lib/editor/collab-session.ts";
import { fileProfile } from "#lib/editor/file-profile.ts";
import {
  keymapHistory,
  loadKeymapExtension,
} from "#lib/editor/keymaps/extension.ts";
import type {
  FileDiagnostic,
  LatexAnalysis,
} from "#lib/editor/latex/analysis/analysis.ts";
import { latexCompletion } from "#lib/editor/latex/analysis/completion.ts";
import { formatDocument } from "#lib/editor/latex/format.ts";
import { toEditorDiagnostic } from "#lib/editor/latex/lint-diagnostics.ts";
import { lintSource } from "#lib/editor/latex/linter.ts";
import {
  latexActions,
  latexKeymap,
} from "#lib/editor/latex/source-commands.ts";
import { cachedLatexMacros, mathPreview } from "#lib/editor/math/preview.ts";
import {
  linesAround,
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
import { useTheme } from "#lib/editor/themes/theme-context.tsx";
import { editorTheme } from "#lib/editor/themes/theme-extensions.ts";
import { type EditorActions, undoActions } from "#lib/projects/commands.ts";
import type { Cursor } from "#lib/projects/workspace-state.ts";
import type { Settings } from "#lib/settings/settings.schema.ts";

import { createSourceSearchPanel } from "./source-search-panel.tsx";

export type EditorDiagnostic = {
  from: number;
  to: number;
  line: number;
  severity: "error" | "warning" | "info";
  message: string;
  source?: string;
};

/** Where the selection is in the source, to keep it when the editor changes. */
export interface SourceSelectionHandle {
  sourceSelection(): { anchor: number; head: number } | undefined;
  /** Brings a place in the source into view, and leaves the selection alone. */
  scrollTo(offset: number): void;
}

export interface CodeEditorProps {
  ref?: Ref<SourceSelectionHandle>;
  filename: string;
  session: CollabSession;
  initialSelection?: { anchor: number; head: number };
  /** Where `OpeningText` was scrolled to when it went. */
  openedAt: RefObject<OpenedAt | null>;
  readOnly: boolean;
  settings: Settings["editor"];
  resolveAnnotations: SourceAnnotationResolver | null;
  projectPaths: readonly string[];
  getAnalysis: () => LatexAnalysis;
  /** What the project's analysis found in this file. */
  problems: readonly FileDiagnostic[];
  /** The project's `[lint.rules]`. */
  lintRules: LintOptions["rules"];
  spelling: SpellingSettings | null;
  /** Words the spelling checker accepts. */
  dictionary: readonly string[];
  reveal: { line: number; seq: number } | null;
  onAddWord: (word: string) => void;
  onNotice: (message: string) => void;
  onDiagnostics: (diagnostics: EditorDiagnostic[]) => void;
  onCursorChange: (cursor: Cursor) => void;
  onSelectAnnotation: (id: string) => void;
  onLocate: (line: number) => void;
  onReview: (
    kind: "comment" | "suggestion",
    range: SourceSelectionRange,
  ) => void;
  /** Asks the agent about part of the file, or to fix a problem there. */
  onAskAgent: (
    range: SourceSelectionRange,
    problem?: Pick<EditorDiagnostic, "severity" | "message" | "source">,
  ) => void;
  onRegisterActions: (actions: EditorActions | null) => void;
}

const compartments = {
  theme: new Compartment(),
  readOnly: new Compartment(),
  vim: new Compartment(),
  preferences: new Compartment(),
  label: new Compartment(),
  lint: new Compartment(),
  spelling: new Compartment(),
  preview: new Compartment(),
};

/** The columns beside the text, in order, and the space that they take. */
const gutters = [lineNumbers(), foldGutter(), lintGutter()];

/**
 * CodeMirror's keys for indenting, jumping to a bracket and going to a line,
 * which are the workspace's for splitting left or down and suggesting.
 */
const workspaceKeys = new Set(["Mod-Alt-\\", "Shift-Mod-\\", "Mod-Alt-g"]);

/** The person's own font size and wrapping. */
function useTextLayout({ fontSize, wrapLines }: Settings["editor"]) {
  return useMemo(
    () => [
      EditorView.theme({
        "&": { height: "100%", fontSize: `${fontSize}px` },
        ".cm-scroller": {
          fontFamily:
            '"JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
          lineHeight: "1.6",
          overflow: "auto",
          overscrollBehavior: "none",
        },
      }),
      wrapLines ? EditorView.lineWrapping : [],
    ],
    [fontSize, wrapLines],
  );
}

/**
 * Measures the lines whenever their editor gets a size. By itself CodeMirror does
 * so a frame later, and until then shows the line numbers in the wrong places.
 */
function measureBeforePaint(view: EditorView) {
  const measure = () => {
    view.requestMeasure();
    // Asking where something is makes it measure now.
    view.coordsAtPos(0);
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(view.dom);
  return () => observer.disconnect();
}

/** A place in a text, which is the same place only while the text is. */
type OpenedAt = { text: string; scroll: StateEffect<unknown> };

/**
 * The text of a file while its live document loads. Every line is where the
 * editor puts it, so nothing moves when the editor takes over.
 */
export function OpeningText({
  filename,
  content,
  settings,
  place,
}: {
  filename: string;
  content: string;
  settings: Settings["editor"];
  place: RefObject<OpenedAt | null>;
}) {
  const { theme } = useTheme();
  const host = useRef<HTMLDivElement>(null);
  const layout = useTextLayout(settings);

  // The place has to be read before the view leaves the page.
  useLayoutEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: content,
        extensions: [
          gutters,
          drawSelection(),
          editorTheme(theme),
          sourceExtensions(filename, fileProfile(filename)).language,
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          layout,
        ],
      }),
    });
    const stopMeasuring = measureBeforePaint(view);
    return () => {
      stopMeasuring();
      place.current = { text: content, scroll: view.scrollSnapshot() };
      view.destroy();
    };
  }, [filename, content, theme, layout, place]);

  return <div ref={host} className="h-full w-full overflow-hidden" />;
}

function cursorOf({ doc, selection }: EditorState): Cursor {
  const { head, from, to } = selection.main;
  const line = doc.lineAt(head);
  return { line: line.number, col: head - line.from + 1, selected: to - from };
}

const lintInputsChanged = StateEffect.define<void>();

function useCompartment(
  view: RefObject<EditorView | null>,
  compartment: Compartment,
  extension: Extension,
) {
  useLayoutEffect(() => {
    const { current } = view;
    // A new editor has it already, and each update lays out the page again.
    if (current && compartment.get(current.state) !== extension)
      current.dispatch({ effects: compartment.reconfigure(extension) });
  }, [view, compartment, extension]);
}

function selectionRange({ state }: EditorView): SourceSelectionRange {
  const { from, to, empty } = state.selection.main;
  return empty
    ? linesAround(state.doc.toString(), from, to)
    : { source: state.doc.toString(), from, to };
}

const problemOf = ({ severity, message, source }: Diagnostic) => ({
  severity: severity === "hint" ? ("info" as const) : severity,
  message,
  source,
});

function insertText(view: EditorView, text: string) {
  view.dispatch(view.state.replaceSelection(text));
  view.focus();
}

function revealLine(view: EditorView, number: number) {
  const { doc } = view.state;
  const line = doc.line(Math.max(1, Math.min(number, doc.lines)));
  view.dispatch({
    selection: { anchor: line.from, head: line.to },
    effects: EditorView.scrollIntoView(line.from, { y: "center" }),
  });
  view.focus();
}

/**
 * React only mounts CodeMirror and hands it new settings. Typing changes the
 * shared document, not the props, so it never renders this component.
 */
export function CodeEditor(props: CodeEditorProps) {
  const { ref, filename, session, readOnly, settings, reveal } = props;
  const { resolveAnnotations, problems, lintRules, spelling, dictionary } =
    props;
  const { theme } = useTheme();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  /** The text that `problems` were found in. */
  const analyzed = useRef<Text>(null);
  const words = useMemo(() => new Set(dictionary), [dictionary]);
  const { language, spelling: hasProse } = fileProfile(filename);

  const { lintDelay } = settings;
  const previews = settings.equationPreview && language === "latex";
  const extensions = {
    theme: useMemo(() => editorTheme(theme), [theme]),
    readOnly: useMemo(
      () => [
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ],
      [readOnly],
    ),
    preferences: useTextLayout(settings),
    label: useMemo(
      () =>
        EditorView.contentAttributes.of({
          "aria-label": `Source for ${filename}`,
        }),
      [filename],
    ),
    lint: useMemo(
      () =>
        linter(
          async ({ state }) => {
            const { doc } = state;
            const { lintRules, problems, onDiagnostics } = latest.current;
            const own =
              language === "latex"
                ? await lintSource(doc.toString(), lintRules).catch(() => [])
                : [];
            if (view.current?.state.doc !== doc) return [];
            const editable = !state.readOnly;
            const found = [
              ...own.map((issue) => toEditorDiagnostic(doc, issue, editable)),
              ...problems.map((issue) =>
                // A fix found in older text could land in the wrong place.
                toEditorDiagnostic(
                  doc,
                  issue,
                  editable && analyzed.current === doc,
                ),
              ),
            ];
            onDiagnostics(
              found.map((diagnostic) => ({
                from: diagnostic.from,
                to: diagnostic.to,
                line: doc.lineAt(diagnostic.from).number,
                ...problemOf(diagnostic),
              })),
            );
            if (!editable) return found;
            return found.map((diagnostic) => ({
              ...diagnostic,
              actions: [
                ...(diagnostic.actions ?? []),
                {
                  name: "Fix with AI",
                  apply({ state }, from, to) {
                    latest.current.onAskAgent(
                      linesAround(state.doc.toString(), from, to),
                      problemOf(diagnostic),
                    );
                  },
                },
              ],
            }));
          },
          {
            delay: lintDelay,
            needsRefresh: ({ transactions }) =>
              transactions.some(({ effects }) =>
                effects.some((effect) => effect.is(lintInputsChanged)),
              ),
          },
        ),
      [language, lintDelay],
    ),
    spelling: useMemo(
      () =>
        spelling && spelling.language !== "off" && hasProse
          ? spellcheck({
              language: spelling.language,
              grammar: spelling.grammar,
              checker: browserProseChecker(),
              delay: lintDelay,
              // Lowercase entries also accept capitalized and uppercase forms.
              isKnown: (word) =>
                latest.current.words.has(word) ||
                latest.current.words.has(word.toLowerCase()),
              addWord: readOnly
                ? undefined
                : (word) => latest.current.onAddWord(word),
              onError: (message) => latest.current.onNotice(message),
            })
          : [],
      [spelling, hasProse, lintDelay, readOnly],
    ),
    preview: useMemo(
      () =>
        previews
          ? mathPreview({
              getMacros: cachedLatexMacros(
                () => view.current?.state.doc.toString() ?? "",
              ),
            })
          : [],
      [previews],
    ),
  };

  // Everything here runs before the browser paints, so that no frame shows the
  // editor empty or without its settings.

  // CodeMirror calls back long after the render that set it up.
  const latest = useRef({ ...props, words });
  useLayoutEffect(() => {
    latest.current = { ...props, words };
  });

  useImperativeHandle(
    ref,
    () => ({
      sourceSelection: () => view.current?.state.selection.main,
      scrollTo: (offset) =>
        view.current?.dispatch({
          effects: EditorView.scrollIntoView(
            Math.min(offset, view.current.state.doc.length),
            { y: "nearest", yMargin: 80 },
          ),
        }),
    }),
    [],
  );

  useLayoutEffect(() => {
    if (!host.current) return;
    const { initialSelection, readOnly } = latest.current;
    const openedAt = latest.current.openedAt.current;
    const { ytext, undoManager, awareness } = session;
    const profile = fileProfile(filename);
    const isLatex = profile.language === "latex";

    const text = ytext.toString();

    const editor = new EditorView({
      parent: host.current,
      scrollTo: openedAt?.text === text ? openedAt.scroll : undefined,
      state: EditorState.create({
        doc: text,
        selection: initialSelection && {
          anchor: Math.min(initialSelection.anchor, ytext.length),
          head: Math.min(initialSelection.head, ytext.length),
        },
        extensions: [
          gutters,
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          search({ createPanel: createSourceSearchPanel }),
          compartments.theme.of(extensions.theme),
          compartments.lint.of(extensions.lint),
          compartments.spelling.of(extensions.spelling),
          compartments.preview.of(extensions.preview),
          keymapHistory.of({
            undo: () => {
              undoManager.undo();
              return true;
            },
            redo: () => {
              undoManager.redo();
              return true;
            },
          }),
          isLatex ? keymap.of(latexKeymap) : [],
          keymap.of(
            [
              ...closeBracketsKeymap,
              ...yUndoManagerKeymap,
              ...searchKeymap,
              ...foldKeymap,
              ...completionKeymap,
              ...defaultKeymap,
              indentWithTab,
            ].filter(({ key }) => !key || !workspaceKeys.has(key)),
          ),
          yCollab(ytext, awareness, { undoManager }),
          compartments.label.of(extensions.label),
          compartments.readOnly.of(extensions.readOnly),
          compartments.vim.of([]),
          compartments.preferences.of(extensions.preferences),
          isLatex
            ? [
                latex(),
                autocompletion({
                  activateOnTypingDelay: 0,
                  interactionDelay: 0,
                  override: [
                    latexCompletion(
                      () => latest.current.getAnalysis(),
                      () => latest.current.projectPaths,
                    ),
                  ],
                }),
              ]
            : [sourceExtensions(filename, profile).language, autocompletion()],
          sourceAnnotationsExtension({
            onSelect: (id) => latest.current.onSelectAnnotation(id),
          }),
          EditorView.updateListener.of(
            ({ state, selectionSet, docChanged }) => {
              if (!selectionSet && !docChanged) return;
              latest.current.onCursorChange(cursorOf(state));
            },
          ),
        ],
      }),
    });
    view.current = editor;
    latest.current.onCursorChange(cursorOf(editor.state));

    const review = (kind: "comment" | "suggestion") => ({
      run: () => latest.current.onReview(kind, selectionRange(editor)),
    });
    latest.current.onRegisterActions({
      find: { run: () => openSearchPanel(editor) },
      ...(isLatex && {
        locate: {
          run: () => {
            const { doc, selection } = editor.state;
            latest.current.onLocate(doc.lineAt(selection.main.head).number);
          },
        },
      }),
      comment: review("comment"),
      ask: { run: () => latest.current.onAskAgent(selectionRange(editor)) },
      ...(!readOnly && {
        insertText: (text) => insertText(editor, text),
        suggest: review("suggestion"),
        ...undoActions(session.undoManager, () => editor.focus()),
        ...(isLatex && {
          ...latexActions(editor),
          format: {
            run: () =>
              void formatDocument(editor).catch(() =>
                latest.current.onNotice("Could not format this file"),
              ),
          },
        }),
      }),
    });

    return () => {
      latest.current.onRegisterActions(null);
      editor.destroy();
      view.current = null;
    };
    // A renamed file keeps the language it was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useCompartment(view, compartments.theme, extensions.theme);
  useCompartment(view, compartments.readOnly, extensions.readOnly);
  useCompartment(view, compartments.preferences, extensions.preferences);
  useCompartment(view, compartments.label, extensions.label);
  useCompartment(view, compartments.lint, extensions.lint);
  useCompartment(view, compartments.spelling, extensions.spelling);
  useCompartment(view, compartments.preview, extensions.preview);

  const vim = settings.keymap === "vim";
  useLayoutEffect(() => {
    if (!vim) return;
    let current = true;
    void loadKeymapExtension("vim").then((extension) => {
      if (current)
        view.current?.dispatch({
          effects: compartments.vim.reconfigure(extension),
        });
    });
    return () => {
      current = false;
      view.current?.dispatch({ effects: compartments.vim.reconfigure([]) });
    };
  }, [session, vim]);

  useLayoutEffect(() => {
    view.current?.dispatch({ effects: personalDictionaryChanged.of() });
  }, [words]);

  useLayoutEffect(() => {
    analyzed.current = view.current?.state.doc ?? null;
  }, [problems]);

  useLayoutEffect(() => {
    view.current?.dispatch({ effects: lintInputsChanged.of() });
  }, [problems, lintRules]);

  useLayoutEffect(() => {
    view.current?.dispatch({
      effects: setSourceAnnotationsEffect.of(resolveAnnotations),
    });
  }, [session, resolveAnnotations]);

  useLayoutEffect(() => {
    if (view.current && reveal) revealLine(view.current, reveal.line);
  }, [reveal]);

  useLayoutEffect(
    () => (view.current ? measureBeforePaint(view.current) : undefined),
    [session],
  );

  return <div ref={host} className="h-full w-full overflow-hidden" />;
}
