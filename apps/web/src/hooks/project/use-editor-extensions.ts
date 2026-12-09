import {
  acceptCompletion,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { indentLess, indentMore } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { openSearchPanel } from "@codemirror/search";
import type { FileDiagnostic } from "@texfolia/latex";
import {
  Compartment,
  EditorState,
  EditorView,
  type Extension,
  keymap,
  Prec,
} from "@uiw/react-codemirror";
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  yCollab,
  ySyncAnnotation,
  yUndoManagerKeymap,
} from "y-codemirror.next";

import type { CollaborativeFile } from "#/lib/collaboration/file";
import {
  clipboardImageFiles,
  droppedImageFiles,
  hasDraggedImages,
} from "#/lib/editor/image-drop";
import {
  loadedKeymapExtension,
  loadKeymapExtension,
} from "#/lib/editor/keymaps/extension";
import {
  type EditorKeymap,
  editorKeymapLabels,
} from "#/lib/editor/keymaps/keymaps";
import {
  editorLanguage,
  type LintRules,
  projectProblemsChanged,
} from "#/lib/editor/latex/language";
import type { ScrollAnchor } from "#/lib/editor/position";
import type { TableInput } from "#/lib/editor/table/table";

let loadedMarkdownSupport: Extension | undefined;
let loadingMarkdownSupport: Promise<Extension> | undefined;

function loadMarkdownSupport() {
  if (loadedMarkdownSupport) return Promise.resolve(loadedMarkdownSupport);
  loadingMarkdownSupport ??= import("#/lib/editor/markdown").then((module) => {
    loadedMarkdownSupport = module.markdownSupport();
    return loadedMarkdownSupport;
  });
  return loadingMarkdownSupport;
}

const none: Extension = [];
// The pending scroll-anchor read of each view.
const scrollFrames = new WeakMap<EditorView, number>();

// Blocks edits from this editor; collaborators' edits still arrive.
const blockEdits = [
  EditorState.transactionFilter.of((transaction) =>
    transaction.docChanged && !transaction.annotation(ySyncAnnotation)
      ? []
      : transaction,
  ),
  // The collaboration binding undoes from this event without a transaction.
  Prec.highest(
    EditorView.domEventHandlers({
      beforeinput: (event) => event.inputType.startsWith("history"),
    }),
  ),
];
const undoKeymap = Prec.highest(keymap.of(yUndoManagerKeymap));

/** Extensions that change while an editor is open, in order of precedence. */
type Dynamic = {
  keymap: Extension;
  history: Extension;
  collaboration: Extension;
  editing: Extension;
  comments: Extension;
  language: Extension;
  mathPreview: Extension;
  spelling: Extension;
  markdown: Extension;
  extra: Extension;
  font: Extension;
  indent: Extension;
  wrapping: Extension;
};
type Compartments = Record<keyof Dynamic, Compartment>;

/**
 * Keeps each extension in a compartment, so a change reconfigures only its own.
 * The returned list never changes, because CodeMirror rebuilds every extension
 * of a list that does.
 */
function useCompartments(
  view: EditorView | null,
  dynamic: Dynamic,
  fixed: () => Extension[],
) {
  const [{ compartments, extensions }] = useState(() => {
    const entries = Object.entries(dynamic).map(
      ([name, extension]) => [name, extension, new Compartment()] as const,
    );
    return {
      compartments: Object.fromEntries(
        entries.map(([name, , compartment]) => [name, compartment]),
      ) as Compartments,
      extensions: [
        ...entries.map(([, extension, compartment]) =>
          compartment.of(extension),
        ),
        ...fixed(),
      ],
    };
  });
  // Before passive effects, which dispatch to the extensions, such as comments.
  useLayoutEffect(() => {
    if (!view) return;
    const effects = Object.entries(compartments).flatMap(
      ([name, compartment]) => {
        const extension = dynamic[name as keyof Dynamic];
        return compartment.get(view.state) === extension
          ? []
          : [compartment.reconfigure(extension)];
      },
    );
    if (effects.length) view.dispatch({ effects });
  });
  return extensions;
}

/**
 * Loads the active keymap lazily and assembles the CodeMirror extensions for
 * collaboration, language support, SyncTeX click-to-reveal, scroll anchor
 * tracking, and formatting/read-only rules.
 */
export function useEditorExtensions({
  view,
  filename,
  isMarkdown,
  collaboration,
  readOnly,
  keymapPreference,
  fontSize,
  wrapLines,
  lintDelay,
  indent,
  history,
  commentExtension,
  mathPreviewExtension,
  spellingExtension,
  extraExtension,
  completion,
  problems,
  lintRules,
  onSyntaxProblems,
  onAddReference,
  onFixWithAi,
  onRevealPdf,
  onImageFiles,
  onPasteTable,
  scrollAnchor,
  onError,
}: {
  view: EditorView | null;
  filename: string;
  isMarkdown: boolean;
  collaboration: CollaborativeFile;
  readOnly: boolean;
  keymapPreference: EditorKeymap;
  fontSize: number;
  wrapLines: boolean;
  lintDelay: number;
  indent: number;
  history: Extension;
  commentExtension: Extension;
  mathPreviewExtension: Extension;
  spellingExtension: Extension;
  extraExtension?: Extension;
  completion?: CompletionSource;
  problems?: FileDiagnostic[];
  lintRules?: LintRules;
  onSyntaxProblems?: (problems: FileDiagnostic[]) => void;
  onAddReference?: (key?: string) => void;
  onFixWithAi?: (problem: { line: number; message: string }) => void;
  /** Shows a line in the PDF; false when SyncTeX can't now. */
  onRevealPdf?: (line: number) => boolean;
  onImageFiles?: (files: File[], dropPos?: number) => void;
  onPasteTable?: (input: TableInput) => boolean;
  scrollAnchor: RefObject<ScrollAnchor | undefined>;
  onError: (message: string) => void;
}) {
  const problemsRef = useRef(problems);
  problemsRef.current = problems;
  const lintRulesRef = useRef(lintRules);
  lintRulesRef.current = lintRules;
  const lintDelayRef = useRef(lintDelay);
  lintDelayRef.current = lintDelay;
  const revealPdf = useRef(onRevealPdf);
  revealPdf.current = onRevealPdf;
  const imageFilesRef = useRef(onImageFiles);
  imageFilesRef.current = onImageFiles;
  const pasteTableRef = useRef(onPasteTable);
  pasteTableRef.current = onPasteTable;
  const syntaxCallback = useRef(onSyntaxProblems);
  syntaxCallback.current = onSyntaxProblems;
  const addReferenceRef = useRef(onAddReference);
  addReferenceRef.current = onAddReference;
  const fixWithAiRef = useRef(onFixWithAi);
  fixWithAiRef.current = onFixWithAi;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const canAddReference = !!onAddReference;
  const canFixWithAi = !!onFixWithAi;

  // Vim and Emacs load on first use; the default keys apply until then.
  const [, setKeymapLoads] = useState(0);
  const keymapExtension = loadedKeymapExtension(keymapPreference);
  useEffect(() => {
    if (keymapExtension) return;
    let live = true;
    const label = editorKeymapLabels[keymapPreference];
    loadKeymapExtension(keymapPreference).then(
      () => {
        if (live) setKeymapLoads((count) => count + 1);
      },
      () => {
        if (live)
          onErrorRef.current(
            `${label} keys could not be loaded. Check your connection and reload the page.`,
          );
      },
    );
    return () => {
      live = false;
    };
  }, [keymapPreference, keymapExtension]);

  useEffect(() => {
    view?.dispatch({ effects: projectProblemsChanged.of() });
  }, [view, problems, lintRules]);

  const language = useMemo(
    () =>
      editorLanguage({
        filename,
        completion,
        getProblems: () => problemsRef.current ?? [],
        getLintRules: () => lintRulesRef.current,
        getLintDelay: () => lintDelayRef.current,
        publishSyntax: (next) => syntaxCallback.current?.(next),
        addReference: canAddReference
          ? (key) => addReferenceRef.current?.(key)
          : undefined,
        fixWithAi: canFixWithAi
          ? (problem) => fixWithAiRef.current?.(problem)
          : undefined,
      }),
    [filename, completion, canAddReference, canFixWithAi],
  );

  // Its plugins keep the configuration they were created with, so this must
  // stay the same for the document, whatever else changes. Otherwise undo would
  // follow edits of a configuration that the text binding does not use.
  const binding = useMemo(
    () =>
      yCollab(collaboration.text, collaboration.awareness, {
        undoManager: collaboration.undoManager,
      }),
    [collaboration],
  );
  const font = useMemo(
    () =>
      EditorView.theme({
        ".cm-content, .cm-gutters": {
          fontFamily: "var(--font-mono)",
          fontSize: `${fontSize}px`,
        },
      }),
    [fontSize],
  );
  const indentation = useMemo(
    () => [EditorState.tabSize.of(indent), indentUnit.of(" ".repeat(indent))],
    [indent],
  );
  const [, setMarkdownLoaded] = useState(0);
  const markdownExtension = isMarkdown ? loadedMarkdownSupport : undefined;
  useEffect(() => {
    if (!isMarkdown || markdownExtension) return;
    let live = true;
    void loadMarkdownSupport().then(() => {
      if (live) setMarkdownLoaded((count) => count + 1);
    });
    return () => {
      live = false;
    };
  }, [isMarkdown, markdownExtension]);
  const markdown = isMarkdown ? (markdownExtension ?? none) : none;

  return useCompartments(
    view,
    {
      keymap: keymapExtension ?? none,
      history,
      collaboration: binding,
      editing: readOnly ? blockEdits : undoKeymap,
      comments: commentExtension,
      language,
      mathPreview: mathPreviewExtension,
      spelling: spellingExtension,
      markdown,
      extra: extraExtension ?? none,
      font,
      indent: indentation,
      wrapping: wrapLines ? EditorView.lineWrapping : none,
    },
    () => [
      EditorView.domEventHandlers({
        // Once a frame, read while attached: a detached scroller reports a
        // scrollTop of 0.
        scroll(_event, view) {
          if (scrollFrames.has(view)) return false;
          scrollFrames.set(
            view,
            requestAnimationFrame(() => {
              scrollFrames.delete(view);
              if (!view.dom.isConnected) return;
              const top = view.scrollDOM.scrollTop - view.documentPadding.top;
              const block = view.lineBlockAtHeight(Math.max(0, top));
              scrollAnchor.current = {
                pos: block.from,
                margin: block.top - top,
              };
            }),
          );
          return false;
        },
        mousedown(event, view) {
          if (
            event.button !== 0 ||
            !(event.metaKey || event.ctrlKey) ||
            !revealPdf.current
          )
            return false;
          const position = view.posAtCoords({
            x: event.clientX,
            y: event.clientY,
          });
          if (position === null) return false;
          // An out-of-date PDF leaves the click to the editor.
          if (!revealPdf.current(view.state.doc.lineAt(position).number))
            return false;
          event.preventDefault();
          return true;
        },
        paste(event, view) {
          if (view.state.readOnly) return false;
          // Check spreadsheet table data before images: desktop Excel puts a
          // bitmap PNG alongside HTML/TSV when copying cells.
          if (pasteTableRef.current && event.clipboardData) {
            const html = event.clipboardData.getData("text/html");
            const text = event.clipboardData.getData("text/plain");
            if (pasteTableRef.current({ html, text })) {
              event.preventDefault();
              return true;
            }
          }
          if (!imageFilesRef.current) return false;
          const images = clipboardImageFiles(event.clipboardData);
          if (!images.length) return false;
          event.preventDefault();
          imageFilesRef.current(images);
          return true;
        },
        dragover(event, view) {
          if (!imageFilesRef.current || view.state.readOnly) return false;
          if (!hasDraggedImages(event.dataTransfer)) return false;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
          return true;
        },
        drop(event, view) {
          if (!imageFilesRef.current || view.state.readOnly) return false;
          const images = droppedImageFiles(event.dataTransfer);
          if (!images.length) return false;
          event.preventDefault();
          const pos =
            view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
            view.state.selection.main.head;
          imageFilesRef.current(images, pos);
          return true;
        },
      }),
      EditorView.theme({ ".cm-scroller": { overflow: "auto" } }),
      Prec.high(keymap.of([{ key: "Tab", run: acceptCompletion }])),
      keymap.of([
        { key: "Mod-h", mac: "Mod-Shift-h", run: openSearchPanel },
        { key: "Mod-]", run: indentMore },
        { key: "Mod-[", run: indentLess },
      ]),
    ],
  );
}
