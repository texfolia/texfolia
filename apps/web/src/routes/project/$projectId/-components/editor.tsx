import type { CompletionSource } from "@codemirror/autocomplete";
import { redoDepth, undoDepth } from "@codemirror/commands";
import { openSearchPanel } from "@codemirror/search";
import {
  IconDots,
  IconEye,
  IconFolderOpen,
  IconMathSymbols,
  IconMessagePlus,
  IconSearch,
} from "@tabler/icons-react";
import type { LatexProblem, TableInput } from "@texfolia/editor";
import {
  addLatexPackage,
  defaultFormatSettings,
  type FormatSettings,
  insertLatexSymbol,
  insertLatexTable,
  packageInsertion,
  tableToLatex,
} from "@texfolia/editor";
import CodeMirror, {
  type EditorState,
  EditorView,
  type Extension,
  type ReactCodeMirrorRef,
  type ViewUpdate,
} from "@uiw/react-codemirror";
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { type Confirmation, ConfirmDialog } from "#/components/confirm-dialog";
import {
  PanelAction,
  PanelActions,
  PanelHeader,
} from "#/components/panel-header";
import { Button } from "#/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "#/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { useEditorTheme } from "#/hooks/use-editor-theme";
import { useLatexFormatter } from "#/hooks/use-latex-formatter";
import { useStableCallback } from "#/hooks/use-stable-callback";
import { documentCachingStopped } from "#/lib/collaboration/browser";
import type { CollaborativeFile } from "#/lib/collaboration/browser";
import { cachedLatexMacros, mathPreview } from "#/lib/editor/math/preview";
import {
  type EditorCommand,
  type EditorJump,
  type EditorSnapshot,
  jumpTo,
  restoreSnapshot,
  selectedLines,
} from "#/lib/editor/position";
import { formatImageSnippet } from "#/lib/projects";
import { hasSourcePreview, imageType } from "#/lib/storage";
import { downloadFile } from "#/lib/storage/browser";
import { useSettings } from "#/providers/settings-provider";
import {
  isEditorCommandDisabled,
  useEditorCommands,
} from "#/routes/project/$projectId/-hooks/use-editor-commands";
import {
  type EditorComments,
  useEditorComments,
} from "#/routes/project/$projectId/-hooks/use-editor-comments";
import { useEditorExtensions } from "#/routes/project/$projectId/-hooks/use-editor-extensions";
import { useEditorShortcuts } from "#/routes/project/$projectId/-hooks/use-editor-shortcuts";
import { useEditorSpellcheck } from "#/routes/project/$projectId/-hooks/use-editor-spellcheck";

import { SymbolPalette, type SymbolPreambleSource } from "./symbol-palette";

export type { EditorComments, EditorSnapshot };

// Constants, because a new object makes CodeMirror rebuild its extensions.
const standaloneSetup = { history: true };
const collaborativeSetup = { history: false };

const packageReasons: Record<string, string> = {
  graphicx: "\\includegraphics",
  booktabs: "\\toprule/\\midrule/\\bottomrule",
  multirow: "\\multirow",
};

type EditorProps = {
  onCursorPosition?: (position: { line: number; column: number }) => void;
  onCommands?: (run: ((command: EditorCommand) => void) | null) => void;
  collaboration?: CollaborativeFile;
  readOnly?: boolean;
  defaultValue?: string;
  savedValue?: string;
  /** Saves itself, so closing the page needs no warning here. */
  autosaved?: boolean;
  filename?: string;
  /** Replaces the file name and wording of a document that is not a file. */
  labels?: {
    title: string;
    region: string;
    source: string;
    placeholder: string;
  };
  onChange?: (value: string) => void;
  onCreateEditor?: (view: EditorView) => void;
  onOpenPreview?: () => void;
  onRevealPdf?: (line: number) => void;
  allowOpenFile?: boolean;
  completion?: CompletionSource;
  extraExtension?: Extension;
  problems?: LatexProblem[];
  onSyntaxProblems?: (problems: LatexProblem[]) => void;
  /** Opens Add reference, for an undefined citation key when one is given. */
  onAddReference?: (key?: string) => void;
  /** Asks the assistant about the selection, or the cursor's line. */
  onAskAi?: (selection: ReturnType<typeof selectedLines>) => void;
  onFixWithAi?: (problem: { line: number; message: string }) => void;
  /** Uploads pasted or dropped image files and returns their project paths. */
  onUploadImages?: (files: File[]) => Promise<string[]>;
  jump?: EditorJump;
  formatSettings?: FormatSettings;
  preamble?: SymbolPreambleSource;
  comments?: EditorComments;
  // Restored once when the view is created.
  initialSnapshot?: EditorSnapshot;
  // Called when the view is destroyed.
  onSnapshot?: (snapshot: EditorSnapshot) => void;
};

export function Editor({
  onCursorPosition,
  onCommands,
  collaboration,
  readOnly = false,
  defaultValue = "",
  savedValue,
  autosaved = false,
  filename = "main.tex",
  labels,
  onChange,
  onCreateEditor,
  onOpenPreview,
  onRevealPdf,
  allowOpenFile = true,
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
  preamble,
  comments,
  initialSnapshot,
  onSnapshot,
}: EditorProps) {
  const theme = useEditorTheme();
  const editor = useRef<ReactCodeMirrorRef>(null);
  const container = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const openRequest = useRef(0);
  // The text the editor starts with. CodeMirror owns it from then on.
  const [initialValue, setInitialValue] = useState(
    () => collaboration?.text.toString() ?? defaultValue,
  );
  const [view, setView] = useState<EditorView | null>(null);
  const docListeners = useRef(new Set<() => void>());
  const [name, setName] = useState(filename);
  const [downloadedValue, setDownloadedValue] = useState(defaultValue);
  const {
    editor: preferences,
    updateEditor,
    spelling,
    addWord,
    spellingLanguage,
  } = useSettings();
  const [error, setError] = useState("");
  const [uploadingImages, setUploadingImages] = useState(0);
  const [suggestedPackages, setSuggestedPackages] = useState<string[]>([]);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [showSymbols, setShowSymbols] = useState(false);
  const [status, setStatus] = useState({ undo: false, redo: false });
  const undoManager = collaboration?.undoManager;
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

  // Compared when it matters, not with every keystroke.
  const isModified = () => text() !== (savedValue ?? downloadedValue);
  const isLatex = /\.(?:tex|ltx|sty|cls)$/i.test(name);
  const isMarkdown = /\.(?:md|markdown)$/i.test(name);
  const previewLabel = isMarkdown
    ? "Open Markdown preview"
    : imageType(name)
      ? "Open image preview"
      : undefined;
  const canFormat = isLatex || /\.bib$/i.test(name);
  const { format, formatting, formatError } = useLatexFormatter(formatSettings);

  useEditorShortcuts({
    container,
    editor,
    isLatex,
    canFormat,
    readOnly,
    format,
    onOpenPreview: hasSourcePreview(name) ? onOpenPreview : undefined,
  });

  const jumpArrived = useEffectEvent(() => {
    const view = editor.current?.view;
    if (view && jump) jumpTo(view, jump);
  });
  useEffect(() => jumpArrived(), [jump]);

  const warnBeforeUnload = useEffectEvent((event: BeforeUnloadEvent) => {
    if (!documentCachingStopped() && isModified()) event.preventDefault();
  });
  useEffect(() => {
    if (autosaved) return;
    const warn = (event: BeforeUnloadEvent) => warnBeforeUnload(event);
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [autosaved]);

  const {
    canAdd: canAddComment,
    commentExtension,
    addComment,
  } = useEditorComments({
    view,
    collaboration,
    comments,
    onError: setError,
  });

  const { spellingExtension, spellingError } = useEditorSpellcheck({
    editor,
    filename: name,
    words: spelling.words,
    spellingLanguage,
    addWord,
  });

  // Without a main file, packages load in this one.
  const ownPreamble = useMemo<SymbolPreambleSource>(
    () => ({
      filename: name,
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
    [name],
  );
  const activePreamble = preamble ?? ownPreamble;
  const preambleSource = useSyncExternalStore(
    activePreamble.subscribe,
    activePreamble.getSource,
    activePreamble.getSource,
  );
  const showMathPreview = isLatex && preferences.equationPreview;
  const preambleSourceRef = useRef(preambleSource);
  preambleSourceRef.current = preambleSource;
  const mathPreviewExtension = useMemo(
    () =>
      showMathPreview
        ? mathPreview({
            getMacros: cachedLatexMacros(() => preambleSourceRef.current),
          })
        : [],
    [showMathPreview],
  );
  const neededPackages =
    isLatex && !readOnly
      ? suggestedPackages.filter(
          (pkg) => packageInsertion(preambleSource, pkg) !== null,
        )
      : [];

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
      void updateEditor({ ...preferences, wrapLines: !preferences.wrapLines }),
    onToggleSymbols: () => setShowSymbols((open) => !open),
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
    filename: name,
    isMarkdown,
    collaboration,
    readOnly,
    keymapPreference: preferences.keymap,
    fontSize: preferences.fontSize,
    wrapLines: preferences.wrapLines,
    indent: formatSettings.indent,
    history,
    commentExtension,
    mathPreviewExtension,
    spellingExtension,
    extraExtension,
    completion,
    problems,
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
    onCreateEditor?.(view);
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
      undo: undoManager
        ? undoManager.undoStack.length > 0
        : undoDepth(state) > 0,
      redo: undoManager
        ? undoManager.redoStack.length > 0
        : redoDepth(state) > 0,
    };
    setStatus((previous) =>
      previous.undo === next.undo && previous.redo === next.redo
        ? previous
        : next,
    );
  });
  const changed = useStableCallback((text: string) => onChange?.(text));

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
      name,
    );
    setDownloadedValue(source);
  }

  function replaceSource(filename: string, source: string) {
    setName(filename);
    setDownloadedValue(source);
    setError("");
    const view = editor.current?.view;
    if (view)
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: source },
        selection: { anchor: 0 },
      });
    else {
      setInitialValue(source);
      onChange?.(source);
    }
    view?.focus();
  }

  async function openFile(file: File) {
    const request = ++openRequest.current;
    try {
      const source = await file.text();
      if (request !== openRequest.current) return;
      if (!isModified()) {
        replaceSource(file.name, source);
        return;
      }
      setConfirmation({
        title: "Replace your current source?",
        description: "Download it first to keep your changes.",
        action: "Replace source",
        onConfirm: () => replaceSource(file.name, source),
      });
    } catch {
      if (request === openRequest.current)
        setError("Could not read this source file. Try opening it again.");
    }
  }

  const commandProps = (command: EditorCommand) => ({
    disabled:
      isEditorCommandDisabled(command, { readOnly, status }) ||
      (command === "format" && formatting),
    onClick: () => runCommand(command),
  });

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger
          render={<div />}
          role="region"
          ref={container}
          aria-label={labels?.region ?? "Source editor"}
          className="bg-background flex h-full min-h-0 min-w-0 flex-col"
        >
          <PanelHeader title={labels?.title ?? name}>
            <PanelActions label="Editor actions">
              {onOpenPreview && previewLabel && (
                <PanelAction
                  label={`${previewLabel} (⌘/Ctrl+Shift+V)`}
                  onClick={onOpenPreview}
                >
                  <IconEye />
                </PanelAction>
              )}
              {allowOpenFile && (
                <PanelAction
                  label="Open source file"
                  onClick={() => fileInput.current?.click()}
                >
                  <IconFolderOpen />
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
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button variant="ghost" size="icon-xs" />}
                  aria-label="More editor actions"
                  title="More editor actions"
                >
                  <IconDots />
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  {onRevealPdf && (
                    <DropdownMenuItem onClick={revealLine}>
                      Reveal in PDF
                    </DropdownMenuItem>
                  )}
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
          )}
          <input
            ref={fileInput}
            type="file"
            accept=".tex,.ltx,.bib,.sty,.cls,.md,.markdown,.txt,text/plain,text/markdown"
            className="hidden"
            aria-label="Choose source file"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void openFile(file);
            }}
          />
          {(error || formatError || spellingError) && (
            <p
              role="alert"
              className="text-destructive border-b px-3 py-2 text-xs"
            >
              {error || formatError || spellingError}
            </p>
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
          {neededPackages.map((packageName) => (
            <div
              key={packageName}
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
            >
              <span>
                Load <code>{packageName}</code> in {activePreamble.filename} so{" "}
                <code>{packageReasons[packageName] ?? packageName}</code>{" "}
                compiles.
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  onClick={() => {
                    activePreamble.addPackage(packageName);
                    setSuggestedPackages((previous) =>
                      previous.filter((pkg) => pkg !== packageName),
                    );
                    editor.current?.view?.focus();
                  }}
                >
                  Add <code>{`\\usepackage{${packageName}}`}</code>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  onClick={() =>
                    setSuggestedPackages((previous) =>
                      previous.filter((pkg) => pkg !== packageName),
                    )
                  }
                >
                  Dismiss
                </Button>
              </div>
            </div>
          ))}
          <CodeMirror
            basicSetup={collaboration ? collaborativeSetup : standaloneSetup}
            readOnly={readOnly}
            editable={!readOnly}
            ref={editor}
            onCreateEditor={viewCreated}
            value={initialValue}
            // Reading the text costs its whole length, so only when it is used.
            onChange={onChange ? changed : undefined}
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
              labels?.source ??
              (isMarkdown ? "Markdown source" : "LaTeX source")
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
        </ContextMenuContent>
      </ContextMenu>
      <ConfirmDialog
        confirmation={confirmation}
        onClose={() => setConfirmation(null)}
        finalFocus={() => editor.current?.view?.contentDOM}
      />
    </>
  );
}
