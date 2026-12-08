import type { CompletionSource } from "@codemirror/autocomplete";
import { openSearchPanel } from "@codemirror/search";
import {
  IconDots,
  IconEye,
  IconMathSymbols,
  IconMessagePlus,
  IconPhotoPlus,
  IconSearch,
  IconTablePlus,
  IconTypography,
} from "@tabler/icons-react";
import type { FileDiagnostic } from "@texfolia/latex";
import { Button } from "@texfolia/ui/components/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@texfolia/ui/components/context-menu";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@texfolia/ui/components/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@texfolia/ui/components/popover";
import { toast } from "@texfolia/ui/components/toast";
import CodeMirror, {
  type EditorState,
  type EditorView,
  type Extension,
  type ReactCodeMirrorRef,
  type ViewUpdate,
} from "@uiw/react-codemirror";
import type { IDockviewPanelProps } from "dockview-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { useStableCallback } from "#/hooks/use-stable-callback";
import type { CollaborativeFile, TextPosition } from "#/lib/collaboration/file";
import { codeMirrorHandle, type EditorHandle } from "#/lib/editor/handle";
import {
  defaultFormatSettings,
  type FormatSettings,
} from "#/lib/editor/latex/format";
import type { LintRules } from "#/lib/editor/latex/language";
import { cachedLatexMacros, mathPreview } from "#/lib/editor/math/preview";
import {
  type EditorCommand,
  type EditorJump,
  type EditorSnapshot,
  jumpTo,
  restoreSnapshot,
  selectedLines,
} from "#/lib/editor/position";
import {
  addLatexPackage,
  insertLatexSymbol,
  packageInsertion,
} from "#/lib/editor/symbols/symbols";
import {
  insertLatexSnippet,
  type LatexSnippet,
} from "#/lib/editor/table/floats";
import {
  insertLatexTable,
  type TableInput,
  tableToLatex,
} from "#/lib/editor/table/table";
import { editorTheme } from "#/lib/editor/themes/theme-extensions";
import { formatImageSnippet } from "#/lib/projects/upload";
import { hasVisualMode } from "#/lib/rich-text/visual-mode";
import { useSettings } from "#/lib/settings/settings-provider";
import { bindingLabel, isMac } from "#/lib/shortcuts/shortcuts";
import { useShortcuts } from "#/lib/shortcuts/shortcuts-provider";
import { hasSourcePreview, imageType } from "#/lib/storage";
import { downloadFile } from "#/lib/storage/browser";
import { useTheme } from "#/lib/theme/theme-provider";
import {
  useWorkspace,
  useWorkspaceActions,
  type Workspace,
} from "#/lib/workspace/workspace-provider";
import {
  isEditorCommandDisabled,
  useEditorCommands,
} from "#/routes/project/$projectId/-hooks/use-editor-commands";
import {
  type EditorComments,
  useEditorComments,
} from "#/routes/project/$projectId/-hooks/use-editor-comments";
import { useEditorExtensions } from "#/routes/project/$projectId/-hooks/use-editor-extensions";
import { useEditorMode } from "#/routes/project/$projectId/-hooks/use-editor-mode";
import { useEditorShortcuts } from "#/routes/project/$projectId/-hooks/use-editor-shortcuts";
import { useEditorSpellcheck } from "#/routes/project/$projectId/-hooks/use-editor-spellcheck";
import { useLatexFormatter } from "#/routes/project/$projectId/-hooks/use-latex-formatter";

import type { FloatInsertContext } from "./insert-float";
import { lazyPanel } from "./lazy-panel";
import { PackageSuggestions } from "./package-suggestions";
import { PanelAction, PanelActions, PanelHeader } from "./panel-header";
import type { SymbolPreambleSource } from "./symbol-palette";

const InsertFigureForm = lazy(async () => ({
  default: (await import("./insert-float")).InsertFigureForm,
}));

const InsertTableForm = lazy(async () => ({
  default: (await import("./insert-float")).InsertTableForm,
}));

const SymbolPalette = lazy(async () => ({
  default: (await import("./symbol-palette")).SymbolPalette,
}));

// Tiptap and ProseMirror load only when a file is shown in visual mode.
const VisualEditor = lazyPanel<EditorProps>("The visual editor", async () => {
  const { VisualEditor } = await import("./visual-editor");
  return VisualEditor;
});

// A constant, because a new object makes CodeMirror rebuild its extensions.
const basicSetup = { history: false };

// Reads whether the PDF is out of date only while the menu is open, so the
// first edit after a compile doesn't render the editor.
function RevealPdfItem({ onClick }: { onClick: () => void }) {
  const stale = useWorkspace((state) => state.stale);
  if (stale) return null;
  return <DropdownMenuItem onClick={onClick}>Reveal in PDF</DropdownMenuItem>;
}

function PreloadedEditor({ value }: { value: string }) {
  const theme = editorTheme(useTheme((state) => state.theme));
  return (
    <div className="flex h-full min-h-0 flex-col">
      <CodeMirror
        value={value}
        theme={theme}
        basicSetup={basicSetup}
        readOnly
        editable={false}
        className="min-h-0 flex-1 overflow-hidden text-sm [&_.cm-editor]:h-full [&_.cm-scroller]:overflow-auto"
      />
    </div>
  );
}

/** What a dock tab passes through to its editor. */
type EditorOptions = {
  filename: string;
  /** Replaces the file name and wording of a document that is not a file. */
  labels?: {
    title: string;
    region: string;
    source: string;
    placeholder: string;
  };
  onOpenPreview?: () => void;
  /** Shows a line in the PDF; false when SyncTeX can't now. */
  onRevealPdf?: (line: number) => boolean;
  completion?: CompletionSource;
  extraExtension?: Extension;
  problems?: FileDiagnostic[];
  onSyntaxProblems?: (problems: FileDiagnostic[]) => void;
  /** Opens Add reference, for an undefined citation key when one is given. */
  onAddReference?: (key?: string) => void;
  /** Asks the assistant about the selection, or the cursor's line. */
  onAskAi?: (selection: ReturnType<typeof selectedLines>) => void;
  onFixWithAi?: (problem: { line: number; message: string }) => void;
  /** Uploads pasted or dropped image files and returns their project paths. */
  onUploadImages?: (files: File[]) => Promise<string[]>;
  formatSettings?: FormatSettings;
  /** Lint rule levels from the project's texfolia.toml. */
  lintRules?: LintRules;
  preamble?: SymbolPreambleSource;
  comments?: EditorComments;
  /** Project images and labels for the figure and table forms. */
  floats?: FloatInsertContext;
};

export type EditorProps = EditorOptions & {
  file: CollaborativeFile;
  readOnly: boolean;
  jump?: EditorJump;
  onCursorPosition: (position: { line: number; column: number }) => void;
  onCommands: (run: ((command: EditorCommand) => void) | null) => void;
  onCreateEditor: (editor: EditorHandle) => void;
  /** Switches between source and visual mode, where a file has both. */
  onToggleMode?: () => void;
  // Restored once when the view is created.
  initialSnapshot?: EditorSnapshot;
  // Called when the view is destroyed.
  onSnapshot: (snapshot: EditorSnapshot) => void;
};

const emptySubscribe = () => () => {};
const noStatus = () => undefined;
const noLabels: readonly string[] = [];
const noFloats: FloatInsertContext = { images: [], labels: () => noLabels };
const noPackages: readonly string[] = [];

/**
 * The editor of one collaborative document, in a dock tab. The document stays
 * connected while its tab is open. While another tab hides it, the editor
 * unmounts and its selection and scroll position are kept.
 */
export function DocumentEditor({
  id,
  panelApi,
  file,
  preloadedContent,
  canWrite,
  jump: requestedJump,
  onAddReference,
  onFixWithAi,
  onUploadImages,
  ...options
}: EditorOptions & {
  id: string;
  panelApi: IDockviewPanelProps["api"];
  file: CollaborativeFile | undefined;
  /** Preloaded source text shown read-only while Yjs syncs. */
  preloadedContent?: string;
  canWrite: boolean;
  jump?: Workspace["jump"];
}) {
  const {
    projectId,
    registerEditor,
    registerCommands,
    reportCursor,
    holdDocument,
  } = useWorkspaceActions();
  const editor = useRef<EditorHandle | null>(null);
  const [mode, setMode] = useEditorMode(
    projectId,
    id,
    hasVisualMode(options.filename) && !options.labels,
  );
  const commandsChanged = useCallback<EditorProps["onCommands"]>(
    (run) => registerCommands(id, run),
    [id, registerCommands],
  );
  const cursorMoved = useCallback<EditorProps["onCursorPosition"]>(
    (position) => reportCursor(id, position),
    [id, reportCursor],
  );
  useEffect(() => {
    if (editor.current) registerEditor(id, editor.current);
    return () => registerEditor(id, null);
  }, [id, registerEditor]);
  // Hidden tabs unmount their editor; dockview keeps the panel itself mounted.
  const subscribeVisibility = useCallback(
    (notify: () => void) => {
      const subscription = panelApi.onDidVisibilityChange(notify);
      return () => subscription.dispose();
    },
    [panelApi],
  );
  const visible = useSyncExternalStore(
    subscribeVisibility,
    () => panelApi.isVisible,
  );
  // Kept as positions in the text, so edits made while the tab is hidden don't
  // shift them.
  const snapshot = useRef<{
    anchor: TextPosition;
    head: TextPosition;
    scroll?: { pos: TextPosition; margin: number };
  }>(null);
  // The jump the last editor already applied, so a remount doesn't repeat it.
  const appliedJump = useRef<Workspace["jump"]>(undefined);
  useEffect(() => {
    let frame = 0;
    const subscription = panelApi.onDidActiveChange(({ isActive }) => {
      cancelAnimationFrame(frame);
      if (isActive)
        frame = requestAnimationFrame(() => editor.current?.focus());
    });
    return () => {
      cancelAnimationFrame(frame);
      subscription.dispose();
    };
  }, [panelApi]);
  // Open tabs stay connected, including while another tab hides them.
  useEffect(() => holdDocument(id), [holdDocument, id]);
  const status = useSyncExternalStore(
    file?.subscribe ?? emptySubscribe,
    file?.getStatus ?? noStatus,
  );
  const initialSnapshot = useMemo<EditorSnapshot | undefined>(() => {
    const saved = snapshot.current;
    if (!visible || !saved || !file) return undefined;
    return {
      anchor: file.index(saved.anchor),
      head: file.index(saved.head),
      scroll: saved.scroll && {
        pos: file.index(saved.scroll.pos),
        margin: saved.scroll.margin,
      },
    };
    // Switching modes re-reads the saved selection.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, file, mode]);
  const jump =
    requestedJump !== appliedJump.current ? requestedJump : undefined;
  if (!file || !status?.ready) {
    if (!visible) return null;
    if (!status?.error && preloadedContent !== undefined)
      return <PreloadedEditor value={preloadedContent} />;
    return (
      <p role="status" className="p-4 text-sm">
        {status?.error || "Connecting to collaboration…"}
      </p>
    );
  }
  if (!visible) return null;
  const readOnly = !canWrite || !status.canWrite;
  const Mode = mode === "visual" ? VisualEditor : Editor;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {(!status.connected || status.error) && (
        <p role="status" className="border-b px-3 py-2 text-xs">
          {status.error || "Offline. Edits will merge when reconnected."}
        </p>
      )}
      <Mode
        {...options}
        onToggleMode={
          mode
            ? () => {
                // Carries the selection over to the other mode.
                const selection = editor.current?.selection();
                if (selection)
                  snapshot.current = {
                    anchor: file.position(selection.from),
                    head: file.position(selection.to),
                  };
                setMode(mode === "visual" ? "source" : "visual");
              }
            : undefined
        }
        onCommands={commandsChanged}
        onCursorPosition={cursorMoved}
        file={file}
        // The editor binds one document for its whole life.
        key={`${file.doc.clientID}:${mode}`}
        readOnly={readOnly}
        onAddReference={readOnly ? undefined : onAddReference}
        onFixWithAi={readOnly ? undefined : onFixWithAi}
        onUploadImages={readOnly ? undefined : onUploadImages}
        onCreateEditor={(handle) => {
          editor.current = handle;
          registerEditor(id, handle);
          if (panelApi.isActive) handle.focus();
        }}
        jump={jump}
        initialSnapshot={initialSnapshot}
        onSnapshot={({ anchor, head, scroll }) => {
          snapshot.current = {
            anchor: file.position(anchor),
            head: file.position(head),
            scroll: scroll && {
              pos: file.position(scroll.pos),
              margin: scroll.margin,
            },
          };
          if (jump) appliedJump.current = jump;
          editor.current = null;
          registerEditor(id, null);
        }}
      />
    </div>
  );
}

function Editor({
  onToggleMode,
  onCursorPosition,
  onCommands,
  file,
  readOnly,
  filename,
  labels,
  onCreateEditor,
  onOpenPreview,
  onRevealPdf,
  completion,
  extraExtension,
  problems,
  onSyntaxProblems,
  onAddReference,
  onAskAi,
  onFixWithAi,
  onUploadImages,
  jump,
  formatSettings = defaultFormatSettings,
  lintRules,
  preamble,
  comments,
  floats,
  initialSnapshot,
  onSnapshot,
}: EditorProps) {
  const theme = editorTheme(useTheme((state) => state.theme));
  const editor = useRef<ReactCodeMirrorRef>(null);
  const container = useRef<HTMLDivElement>(null);
  // The text the editor starts with. CodeMirror owns it from then on.
  const [initialValue] = useState(() => file.text.toString());
  const [view, setView] = useState<EditorView | null>(null);
  const docListeners = useRef(new Set<() => void>());
  const {
    editor: preferences,
    updateEditor,
    spelling,
    addWord,
    projectSpelling,
  } = useSettings(({ preferences, updateEditor, addWord, projectConfig }) => ({
    editor: preferences.editor,
    updateEditor,
    spelling: preferences.spelling,
    addWord,
    projectSpelling: projectConfig?.settings.spelling,
  }));
  const [error, setError] = useState("");
  const shortcuts = useShortcuts();
  const [mac] = useState(isMac);
  const [uploadingImages, setUploadingImages] = useState(0);
  const [suggestedPackages, setSuggestedPackages] = useState<string[]>([]);
  const [showSymbols, setShowSymbols] = useState(false);
  const [insertForm, setInsertForm] = useState<"figure" | "table" | null>(null);
  const [status, setStatus] = useState({ undo: false, redo: false });
  const { undoManager } = file;
  const createdView = useRef<EditorView | null>(null);
  const text = () => createdView.current?.state.doc.toString() ?? initialValue;
  const scrollAnchor = useRef(initialSnapshot?.scroll);
  const snapshotCallback = useRef(onSnapshot);
  snapshotCallback.current = onSnapshot;

  useEffect(
    () => () => {
      const state = createdView.current?.state;
      if (!state) return;
      snapshotCallback.current?.({
        anchor: state.selection.main.anchor,
        head: state.selection.main.head,
        scroll: scrollAnchor.current,
      });
    },
    [],
  );

  const isLatex = /\.(?:tex|ltx|sty|cls)$/i.test(filename);
  const isMarkdown = /\.(?:md|markdown)$/i.test(filename);
  // Floats belong in documents, not in packages or classes.
  const floatFile = /\.(?:tex|ltx)$/i.test(filename);
  const canInsertFloat = floatFile && !readOnly;
  const previewLabel = isMarkdown
    ? "Open Markdown preview"
    : imageType(filename)
      ? "Open image preview"
      : undefined;
  const canFormat = isLatex || /\.bib$/i.test(filename);
  const { format, formatting, formatError } = useLatexFormatter(formatSettings);

  useEditorShortcuts({
    container,
    editor,
    isLatex,
    canFormat,
    readOnly,
    format,
    onOpenPreview: hasSourcePreview(filename) ? onOpenPreview : undefined,
  });

  const jumpArrived = useEffectEvent(() => {
    const view = editor.current?.view;
    if (view && jump) jumpTo(view, jump);
  });
  useEffect(() => jumpArrived(), [jump]);

  const {
    canAdd: canAddComment,
    commentExtension,
    addComment,
  } = useEditorComments({
    view,
    collaboration: file,
    comments,
    onError: setError,
  });

  const { spellingExtension, spellingError } = useEditorSpellcheck({
    editor,
    filename,
    words: spelling.words,
    spelling: projectSpelling,
    addWord,
  });

  const editorNotice = error || formatError || spellingError;
  const lastEditorNotice = useRef("");
  useEffect(() => {
    if (!editorNotice) {
      lastEditorNotice.current = "";
      return;
    }
    if (lastEditorNotice.current === editorNotice) return;
    lastEditorNotice.current = editorNotice;
    toast.add({
      title: editorNotice,
      type: "error",
    });
  }, [editorNotice]);

  // Without a main file, packages load in this one.
  const ownPreamble = useMemo<SymbolPreambleSource>(
    () => ({
      filename,
      subscribe(listener) {
        docListeners.current.add(listener);
        return () => {
          docListeners.current.delete(listener);
        };
      },
      getSource: () => createdView.current?.state.doc.toString() ?? "",
      addPackage(packageName) {
        const view = createdView.current;
        if (view) addLatexPackage(packageName)(view);
      },
    }),
    [filename],
  );
  const activePreamble = preamble ?? ownPreamble;
  // Read when needed, not followed: following the main file's text would
  // render this editor on every keystroke.
  const activePreambleRef = useRef(activePreamble);
  activePreambleRef.current = activePreamble;
  const showMathPreview = isLatex && preferences.equationPreview;
  const mathPreviewExtension = useMemo(
    () =>
      showMathPreview
        ? mathPreview({
            getMacros: cachedLatexMacros(() =>
              activePreambleRef.current.getSource(),
            ),
          })
        : [],
    [showMathPreview],
  );

  const suggestPackages = useStableCallback((packages: string[]) => {
    const source = activePreamble.getSource();
    const missing = packages.filter(
      (pkg) => packageInsertion(source, pkg) !== null,
    );
    if (!missing.length) return;
    setSuggestedPackages((previous) => [
      ...previous,
      ...missing.filter((pkg) => !previous.includes(pkg)),
    ]);
  });

  const pasteTable = useStableCallback((input: TableInput) => {
    if (!isLatex || readOnly) return false;
    const currentView = createdView.current;
    if (
      !currentView ||
      !currentView.dom.isConnected ||
      currentView.state.readOnly
    )
      return false;
    const result = tableToLatex(input, {
      indent: " ".repeat(formatSettings.indent),
    });
    if (!result) return false;
    if (!insertLatexTable(result.latex)(currentView)) return false;
    currentView.focus();
    suggestPackages(result.packages);
    return true;
  });

  // Back to the text, unless focus has already moved on, as a dialog opened
  // while the form was closing would have taken it.
  const returnFocusToEditor = () => {
    const active = document.activeElement;
    const lost =
      !active ||
      active === document.body ||
      !!active.closest("[data-slot=popover-content]");
    return lost ? (createdView.current?.contentDOM ?? true) : false;
  };

  const insertSnippet = useStableCallback((snippet: LatexSnippet) => {
    const currentView = createdView.current;
    setInsertForm(null);
    if (!currentView?.dom.isConnected) return;
    if (!insertLatexSnippet(snippet)(currentView)) {
      setError("This file can't be edited right now.");
      return;
    }
    currentView.focus();
    suggestPackages(snippet.packages);
  });

  const { history, runCommand } = useEditorCommands({
    editor,
    undoManager,
    readOnly,
    isLatex,
    canFormat,
    formatting,
    format,
    onPasteTable: isLatex && !readOnly ? pasteTable : undefined,
    onToggleWrap: () =>
      updateEditor({ ...preferences, wrapLines: !preferences.wrapLines }),
    onToggleSymbols: () => setShowSymbols((open) => !open),
    onInsertFloat: canInsertFloat
      ? // After the menu or palette that ran it has closed.
        (kind) => setTimeout(() => setInsertForm(kind), 0)
      : undefined,
    onError: setError,
    onCommands,
  });

  const insertImages = useStableCallback(
    (imageFiles: File[], dropPos?: number) => {
      if (!onUploadImages || readOnly) return;
      setError("");
      setUploadingImages((count) => count + imageFiles.length);
      void onUploadImages(imageFiles)
        .then((uploadedPaths) => {
          if (!uploadedPaths.length) return;
          const currentView = createdView.current;
          if (
            !currentView ||
            !currentView.dom.isConnected ||
            currentView.state.readOnly
          )
            return;
          const snippet = formatImageSnippet(uploadedPaths, { isMarkdown });
          const docLength = currentView.state.doc.length;
          const range =
            dropPos !== undefined
              ? {
                  from: Math.min(Math.max(0, dropPos), docLength),
                  to: Math.min(Math.max(0, dropPos), docLength),
                }
              : currentView.state.selection.main;
          currentView.dispatch({
            changes: { from: range.from, to: range.to, insert: snippet },
            selection: { anchor: range.from + snippet.length },
            userEvent: dropPos !== undefined ? "input.drop" : "input.paste",
            scrollIntoView: true,
          });
          currentView.focus();
          if (isLatex) suggestPackages(["graphicx"]);
        })
        .catch((uploadError: unknown) => {
          setError(
            uploadError instanceof Error
              ? uploadError.message
              : "Image upload failed. Try again when online.",
          );
        })
        .finally(() => {
          setUploadingImages((count) => Math.max(0, count - imageFiles.length));
        });
    },
  );

  const extensions = useEditorExtensions({
    view,
    filename,
    isMarkdown,
    collaboration: file,
    readOnly,
    keymapPreference: preferences.keymap,
    fontSize: preferences.fontSize,
    wrapLines: preferences.wrapLines,
    lintDelay: preferences.lintDelay,
    indent: formatSettings.indent,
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
    onImageFiles:
      !readOnly && onUploadImages && (isLatex || isMarkdown)
        ? insertImages
        : undefined,
    onPasteTable: isLatex && !readOnly ? pasteTable : undefined,
    scrollAnchor,
    onError: setError,
  });

  const viewCreated = useStableCallback((view: EditorView) => {
    createdView.current = view;
    setView(view);
    if (initialSnapshot) restoreSnapshot(view, initialSnapshot);
    // Files connect when opened, so a jump can precede the editor.
    if (jump) jumpTo(view, jump);
    onCreateEditor?.(codeMirrorHandle(view));
    reportPosition(view.state);
  });
  function reportPosition(state: EditorState) {
    const { head } = state.selection.main;
    const line = state.doc.lineAt(head);
    onCursorPosition?.({ line: line.number, column: head - line.from + 1 });
  }
  const viewUpdated = useStableCallback((update: ViewUpdate) => {
    const { state, selectionSet, docChanged, changes } = update;
    if (docChanged && scrollAnchor.current)
      scrollAnchor.current = {
        ...scrollAnchor.current,
        pos: changes.mapPos(scrollAnchor.current.pos, -1),
      };
    if (selectionSet || docChanged) reportPosition(state);
    if (docChanged) for (const listener of docListeners.current) listener();
    const next = {
      undo: undoManager.undoStack.length > 0,
      redo: undoManager.redoStack.length > 0,
    };
    setStatus((previous) =>
      previous.undo === next.undo && previous.redo === next.redo
        ? previous
        : next,
    );
  });

  function askAi() {
    const view = editor.current?.view;
    if (view) onAskAi?.(selectedLines(view.state));
  }

  function find() {
    const view = editor.current?.view;
    if (view) openSearchPanel(view);
  }

  function revealLine() {
    const view = editor.current?.view;
    if (view)
      onRevealPdf?.(
        view.state.doc.lineAt(view.state.selection.main.head).number,
      );
  }

  function download() {
    const source = text();
    downloadFile(
      new Blob([source], { type: "text/plain;charset=utf-8" }),
      filename,
    );
  }

  const commandProps = (command: EditorCommand) => ({
    disabled:
      isEditorCommandDisabled(command, { readOnly, status }) ||
      (command === "format" && formatting),
    onClick: () => runCommand(command),
  });

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div />}
        role="region"
        ref={container}
        aria-label={labels?.region ?? "Source editor"}
        className="bg-background flex h-full min-h-0 min-w-0 flex-col"
      >
        <PanelHeader title={labels?.title ?? filename}>
          <PanelActions label="Editor actions">
            {onToggleMode && (
              <PanelAction label="Visual editor" onClick={onToggleMode}>
                <IconTypography />
              </PanelAction>
            )}
            {onOpenPreview && previewLabel && (
              <PanelAction
                label={`${previewLabel} (${bindingLabel(shortcuts.markdown || "Mod+Shift+V", mac)})`}
                onClick={onOpenPreview}
              >
                <IconEye />
              </PanelAction>
            )}
            {canAddComment && (
              <PanelAction label="Add comment" onClick={addComment}>
                <IconMessagePlus />
              </PanelAction>
            )}
            <PanelAction label="Find and replace" onClick={find}>
              <IconSearch />
            </PanelAction>
            {isLatex && (
              <PanelAction
                label="LaTeX symbols"
                disabled={readOnly}
                aria-expanded={showSymbols}
                onClick={() => setShowSymbols((open) => !open)}
              >
                <IconMathSymbols />
              </PanelAction>
            )}
            {floatFile &&
              (["figure", "table"] as const).map((kind) => (
                <Popover
                  key={kind}
                  open={insertForm === kind}
                  onOpenChange={(open) => setInsertForm(open ? kind : null)}
                >
                  <PopoverTrigger
                    render={
                      <PanelAction
                        label={`Insert ${kind}`}
                        disabled={readOnly}
                      />
                    }
                  >
                    {kind === "figure" ? <IconPhotoPlus /> : <IconTablePlus />}
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    className="w-80"
                    finalFocus={returnFocusToEditor}
                  >
                    {(() => {
                      const Form =
                        kind === "figure" ? InsertFigureForm : InsertTableForm;
                      return (
                        <Suspense
                          fallback={
                            <p className="text-muted-foreground py-4 text-xs">
                              Loading…
                            </p>
                          }
                        >
                          <Form
                            context={{
                              ...(floats ?? noFloats),
                              upload: onUploadImages,
                            }}
                            indent={" ".repeat(formatSettings.indent)}
                            onInsert={insertSnippet}
                            onCancel={() => setInsertForm(null)}
                          />
                        </Suspense>
                      );
                    })()}
                  </PopoverContent>
                </Popover>
              ))}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="icon-xs" />}
                aria-label="More editor actions"
                title="More editor actions"
              >
                <IconDots />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {onRevealPdf && <RevealPdfItem onClick={revealLine} />}
                <DropdownMenuItem {...commandProps("undo")}>
                  Undo
                </DropdownMenuItem>
                <DropdownMenuItem {...commandProps("redo")}>
                  Redo
                </DropdownMenuItem>
                {onAskAi && (
                  <DropdownMenuItem onClick={askAi}>
                    Ask AI about selection
                  </DropdownMenuItem>
                )}
                {onAddReference && canFormat && (
                  <DropdownMenuItem
                    disabled={readOnly}
                    onClick={() => onAddReference()}
                  >
                    Add reference…
                  </DropdownMenuItem>
                )}
                {canFormat && (
                  <DropdownMenuItem {...commandProps("format")}>
                    Format document
                  </DropdownMenuItem>
                )}
                <DropdownMenuCheckboxItem
                  checked={preferences.wrapLines}
                  onCheckedChange={() => runCommand("wrap")}
                >
                  Wrap lines
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={download}>
                  Download source
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </PanelActions>
        </PanelHeader>
        {isLatex && !readOnly && showSymbols && (
          <Suspense fallback={null}>
            <SymbolPalette
              preamble={preamble ?? ownPreamble}
              onInsert={(symbol) => {
                const view = editor.current?.view;
                if (view) {
                  insertLatexSymbol(symbol)(view);
                  view.focus();
                }
              }}
              onClose={() => {
                setShowSymbols(false);
                editor.current?.view?.focus();
              }}
            />
          </Suspense>
        )}
        {uploadingImages > 0 && (
          <p
            role="status"
            className="text-muted-foreground border-b px-3 py-1.5 text-xs"
          >
            {uploadingImages === 1
              ? "Uploading image…"
              : `Uploading ${uploadingImages} images…`}
          </p>
        )}
        <PackageSuggestions
          packages={isLatex && !readOnly ? suggestedPackages : noPackages}
          preamble={activePreamble}
          onAdd={(packageName) => {
            activePreamble.addPackage(packageName);
            setSuggestedPackages((previous) =>
              previous.filter((pkg) => pkg !== packageName),
            );
            editor.current?.view?.focus();
          }}
          onDismiss={(packageName) =>
            setSuggestedPackages((previous) =>
              previous.filter((pkg) => pkg !== packageName),
            )
          }
        />
        <CodeMirror
          basicSetup={basicSetup}
          readOnly={readOnly}
          editable={!readOnly}
          ref={editor}
          onCreateEditor={viewCreated}
          value={initialValue}
          onUpdate={viewUpdated}
          extensions={extensions}
          height="100%"
          theme={theme}
          placeholder={
            labels?.placeholder ??
            (isMarkdown
              ? "Write your Markdown here…"
              : "Write your LaTeX here…")
          }
          aria-label={
            labels?.source ?? (isMarkdown ? "Markdown source" : "LaTeX source")
          }
          className="min-h-0 flex-1 overflow-hidden [&>.cm-editor]:h-full"
        />
      </ContextMenuTrigger>
      <ContextMenuContent>
        {onAskAi && (
          <ContextMenuItem onClick={askAi}>
            Ask AI about selection
          </ContextMenuItem>
        )}
        {canAddComment && (
          <ContextMenuItem onClick={addComment}>Add comment</ContextMenuItem>
        )}
        <ContextMenuItem {...commandProps("cut")}>Cut</ContextMenuItem>
        <ContextMenuItem {...commandProps("copy")}>Copy</ContextMenuItem>
        <ContextMenuItem {...commandProps("paste")}>Paste</ContextMenuItem>
        <ContextMenuItem {...commandProps("selectAll")}>
          Select all
        </ContextMenuItem>
        <ContextMenuItem {...commandProps("undo")}>Undo</ContextMenuItem>
        <ContextMenuItem {...commandProps("redo")}>Redo</ContextMenuItem>
        <ContextMenuItem {...commandProps("find")}>Find</ContextMenuItem>
        {canFormat && (
          <ContextMenuItem {...commandProps("format")}>
            Format document
          </ContextMenuItem>
        )}
        {isLatex && (
          <ContextMenuItem {...commandProps("symbols")}>
            Symbol palette
          </ContextMenuItem>
        )}
        {floatFile && (
          <>
            <ContextMenuItem {...commandProps("figure")}>
              Insert figure…
            </ContextMenuItem>
            <ContextMenuItem {...commandProps("table")}>
              Insert table…
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
