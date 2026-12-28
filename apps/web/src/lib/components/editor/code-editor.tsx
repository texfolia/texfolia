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
import { formatLatex, initTexFmt } from "@texfolia/fmt";
import type { LintOptions } from "@texfolia/lint";
import {
  type Ref,
  type RefObject,
  useEffect,
  useImperativeHandle,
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
import { toEditorDiagnostic } from "#lib/editor/latex/lint-diagnostics.ts";
import { lintSource } from "#lib/editor/latex/linter.ts";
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
import type { Settings } from "#lib/settings/settings.schema.ts";

import type { EditorActions } from "./editor-actions.ts";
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
  onCursorChange: (line: number, col: number) => void;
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

const lintInputsChanged = StateEffect.define<void>();

function useCompartment(
  view: RefObject<EditorView | null>,
  compartment: Compartment,
  extension: Extension,
) {
  useEffect(() => {
    view.current?.dispatch({ effects: compartment.reconfigure(extension) });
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

async function formatDocument(view: EditorView) {
  const { doc } = view.state;
  const source = doc.toString();
  await initTexFmt();
  const { output } = await formatLatex(source);
  // Someone may have typed while the formatter was loading.
  if (view.state.doc !== doc || !output || output === source) return;
  view.dispatch({ changes: { from: 0, to: doc.length, insert: output } });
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

  // CodeMirror calls back long after the render that set it up.
  const latest = useRef({ ...props, words });
  useEffect(() => {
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

  useEffect(() => {
    if (!host.current) return;
    const { initialSelection, readOnly } = latest.current;
    const { ytext, undoManager, awareness } = session;
    const profile = fileProfile(filename);
    const isLatex = profile.language === "latex";

    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: ytext.toString(),
        selection: initialSelection && {
          anchor: Math.min(initialSelection.anchor, ytext.length),
          head: Math.min(initialSelection.head, ytext.length),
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
          compartments.theme.of([]),
          lintGutter(),
          compartments.lint.of([]),
          compartments.spelling.of([]),
          compartments.preview.of([]),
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
          keymap.of([
            ...closeBracketsKeymap,
            ...yUndoManagerKeymap,
            ...searchKeymap,
            ...foldKeymap,
            ...completionKeymap,
            ...defaultKeymap,
            indentWithTab,
          ]),
          yCollab(ytext, awareness, { undoManager }),
          compartments.label.of([]),
          compartments.readOnly.of([]),
          compartments.vim.of([]),
          compartments.preferences.of([]),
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
              const { head } = state.selection.main;
              const line = state.doc.lineAt(head);
              latest.current.onCursorChange(line.number, head - line.from + 1);
            },
          ),
        ],
      }),
    });
    view.current = editor;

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
        ...(isLatex && {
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

  useCompartment(
    view,
    compartments.theme,
    useMemo(() => editorTheme(theme), [theme]),
  );

  useCompartment(
    view,
    compartments.readOnly,
    useMemo(
      () => [
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ],
      [readOnly],
    ),
  );

  const { fontSize, wrapLines } = settings;
  useCompartment(
    view,
    compartments.preferences,
    useMemo(
      () => [
        EditorView.theme({
          "&": { height: "100%", fontSize: `${fontSize}px` },
          ".cm-scroller": {
            fontFamily:
              '"JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
            lineHeight: "1.6",
            overflow: "auto",
          },
        }),
        wrapLines ? EditorView.lineWrapping : [],
      ],
      [fontSize, wrapLines],
    ),
  );

  useCompartment(
    view,
    compartments.label,
    useMemo(
      () =>
        EditorView.contentAttributes.of({
          "aria-label": `Source for ${filename}`,
        }),
      [filename],
    ),
  );

  const vim = settings.keymap === "vim";
  useEffect(() => {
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

  const { lintDelay } = settings;
  useCompartment(
    view,
    compartments.lint,
    useMemo(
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
  );

  useCompartment(
    view,
    compartments.spelling,
    useMemo(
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
  );

  const previews = settings.equationPreview && language === "latex";
  useCompartment(
    view,
    compartments.preview,
    useMemo(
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
  );

  useEffect(() => {
    view.current?.dispatch({ effects: personalDictionaryChanged.of() });
  }, [words]);

  useEffect(() => {
    analyzed.current = view.current?.state.doc ?? null;
  }, [problems]);

  useEffect(() => {
    view.current?.dispatch({ effects: lintInputsChanged.of() });
  }, [problems, lintRules]);

  useEffect(() => {
    view.current?.dispatch({
      effects: setSourceAnnotationsEffect.of(resolveAnnotations),
    });
  }, [session, resolveAnnotations]);

  useEffect(() => {
    if (view.current && reveal) revealLine(view.current, reveal.line);
  }, [reveal]);

  return <div ref={host} className="h-full w-full overflow-hidden" />;
}
