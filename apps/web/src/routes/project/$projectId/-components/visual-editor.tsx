import {
  IconBold,
  IconCode,
  IconDots,
  IconItalic,
  IconLink,
  IconList,
  IconListNumbers,
  IconMath,
  IconMathFunction,
  IconMathSymbols,
  IconMessagePlus,
  IconPhotoPlus,
  IconQuote,
  IconTablePlus,
} from "@tabler/icons-react";
import { packageInsertion } from "@texfolia/latex-symbols";
import {
  type LatexSnippet,
  type TableInput,
  tableToLatex,
} from "@texfolia/latex-table";
import { escapeUrl } from "@texfolia/rich-text/latex";
import { Button } from "@texfolia/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@texfolia/ui/components/dropdown-menu";
import { Input } from "@texfolia/ui/components/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@texfolia/ui/components/popover";
import { toast } from "@texfolia/ui/components/toast";
import type { Editor as TiptapEditor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import { EditorContent } from "@tiptap/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { latexEditorExtensions } from "#/components/rich-text/extensions";
import {
  openSelectedSource,
  type SourceEditing,
} from "#/components/rich-text/source-views";
import { useSourceEditor } from "#/components/rich-text/use-source-editor";
import { useStableCallback } from "#/hooks/use-stable-callback";
import {
  createCommentAnchor,
  resolveCommentAnchor,
} from "#/lib/comments/anchor";
import { commentQuote } from "#/lib/comments/project-comments.schema";
import { sourceLines } from "#/lib/editor/handle";
import {
  clipboardImageFiles,
  droppedImageFiles,
} from "#/lib/editor/image-drop";
import { defaultFormatSettings } from "#/lib/editor/latex/format";
import { cachedLatexMacros } from "#/lib/editor/math/preview";
import type { EditorCommand } from "#/lib/editor/position";
import { formatImageSnippet } from "#/lib/projects/upload";
import {
  refreshDecorations,
  SourceDecorations,
  type SourceRange,
} from "#/lib/rich-text/decorations";
import { latexFormat } from "#/lib/rich-text/formats";
import { bindingLabel, isMac } from "#/lib/shortcuts/shortcuts";
import { downloadFile } from "#/lib/storage/browser";
import { useShortcuts } from "#/providers/shortcuts-provider";

import type { EditorProps } from "./document-editor";
import {
  type FloatInsertContext,
  InsertFigureForm,
  InsertTableForm,
} from "./insert-float";
import { PackageSuggestions } from "./package-suggestions";
import { PanelAction, PanelActions, PanelHeader } from "./panel-header";
import { SymbolPalette, type SymbolPreambleSource } from "./symbol-palette";

export type EditorMode = "source" | "visual";

const modeKey = (projectId: string, id: string) =>
  `texfolia:editor-mode:${projectId}:${id}`;

/**
 * Source or visual mode for one file, remembered in this browser. Source is
 * the default; files without a visual mode have none (null).
 */
export function useEditorMode(
  projectId: string,
  id: string,
  available: boolean,
): [EditorMode | null, (mode: EditorMode) => void] {
  const [mode, setMode] = useState<EditorMode>(() => {
    try {
      return localStorage.getItem(modeKey(projectId, id)) === "visual"
        ? "visual"
        : "source";
    } catch {
      return "source";
    }
  });
  const choose = useCallback(
    (next: EditorMode) => {
      setMode(next);
      try {
        if (next === "visual")
          localStorage.setItem(modeKey(projectId, id), next);
        else localStorage.removeItem(modeKey(projectId, id));
      } catch {
        // Not remembered, which is fine.
      }
    },
    [projectId, id],
  );
  return [available ? mode : null, choose];
}

const noFloats: FloatInsertContext = { images: [], labels: () => [] };
const emptyRanges: readonly SourceRange[] = [];

/** Source that reads as LaTeX, pasted as source rather than as text. */
const latexLike = /\\[A-Za-z]+|\$[^$\n]+\$|(?:^|\n)\s*%/;

const headingCommands = [
  ["section", "Section"],
  ["subsection", "Subsection"],
  ["subsubsection", "Subsubsection"],
] as const;

/**
 * The visual (rich-text) editor of a LaTeX file. It is a view of the file's
 * source, which stays what is stored, compiled and shared: edits here are
 * written to the source as they happen, and source edits from anyone show up
 * here. LaTeX it does not model is shown as source, and edited in place.
 */
export function VisualEditor({
  file,
  readOnly,
  filename,
  labels,
  onToggleMode,
  onCreateEditor,
  onCursorPosition,
  onCommands,
  onRevealPdf,
  onAddReference,
  onAskAi,
  onUploadImages,
  formatSettings = defaultFormatSettings,
  preamble,
  comments,
  floats,
  jump,
  initialSnapshot,
  onSnapshot,
}: EditorProps) {
  const [error, setError] = useState("");
  const [mac] = useState(isMac);
  const lastVisualError = useRef("");
  useEffect(() => {
    if (!error) {
      lastVisualError.current = "";
      return;
    }
    if (lastVisualError.current === error) return;
    lastVisualError.current = error;
    toast.add({ title: error, type: "error" });
  }, [error]);
  const [uploadingImages, setUploadingImages] = useState(0);
  const [suggestedPackages, setSuggestedPackages] = useState<string[]>([]);
  const [showSymbols, setShowSymbols] = useState(false);
  const [insertForm, setInsertForm] = useState<"figure" | "table" | null>(null);
  const indent = " ".repeat(formatSettings.indent);
  const floatFile = /\.(?:tex|ltx)$/i.test(filename);

  // This file is its own preamble when there is no main file.
  const ownPreamble = useMemo<SymbolPreambleSource>(
    () => ({
      filename,
      subscribe: (listener) => {
        const observer = () => listener();
        file.text.observe(observer);
        return () => file.text.unobserve(observer);
      },
      getSource: () => file.text.toString(),
      addPackage: (name) => {
        const source = file.text.toString();
        const insertion = packageInsertion(source, name);
        if (insertion)
          bindingRef.current?.editSource(
            insertion.from,
            insertion.from,
            insertion.insert,
            false,
          );
      },
    }),
    [file, filename],
  );
  const activePreamble = preamble ?? ownPreamble;
  const preambleSource = useSyncExternalStore(
    activePreamble.subscribe,
    activePreamble.getSource,
    activePreamble.getSource,
  );
  const preambleRef = useRef(preambleSource);
  preambleRef.current = preambleSource;
  const neededPackages = readOnly
    ? []
    : suggestedPackages.filter(
        (name) => packageInsertion(preambleSource, name) !== null,
      );
  const suggestPackages = useStableCallback((packages: readonly string[]) => {
    const source = activePreamble.getSource();
    const missing = packages.filter(
      (name) => packageInsertion(source, name) !== null,
    );
    if (missing.length)
      setSuggestedPackages((previous) => [
        ...previous,
        ...missing.filter((name) => !previous.includes(name)),
      ]);
  });

  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const bindingRef =
    useRef<ReturnType<typeof useSourceEditor>["binding"]>(null);
  const commentsRef = useRef<{
    ranges: readonly SourceRange[];
    activeId?: string;
  }>({ ranges: emptyRanges });
  const selectCommentRef = useRef(comments?.onSelect);
  selectCommentRef.current = comments?.onSelect;

  const extensions = useMemo(() => {
    const editing: SourceEditing = {
      readOnly: () => readOnlyRef.current,
      macros: cachedLatexMacros(() => preambleRef.current),
      edit: (pos, node: ProseMirrorNode, raw) => {
        const binding = bindingRef.current;
        if (!binding) return;
        const range = binding.sourceRange(pos, pos + node.nodeSize);
        binding.editSource(range.from, range.to, raw);
      },
    };
    return [
      ...latexEditorExtensions({
        editing,
        undoManager: file.undoManager,
        placeholder: "Write here… Type $x$ for math.",
      }),
      SourceDecorations.configure({
        format: latexFormat,
        doc: file.doc,
        text: file.text,
        awareness: file.awareness,
        comments: () => commentsRef.current,
        onSelectComment: (id) => selectCommentRef.current?.(id),
      }),
    ];
  }, [file]);

  /** Inserts source at the cursor, or after the cursor's block. */
  const insertSource = useStableCallback(
    (text: string, { block = false }: { block?: boolean } = {}) => {
      const binding = bindingRef.current;
      const editor = binding?.editor;
      if (!binding || !editor || readOnlyRef.current) return false;
      const { from, to, $from } = editor.state.selection;
      if (!block) {
        const range = binding.sourceRange(from, to);
        binding.editSource(range.from, range.to, text);
      } else {
        // After the top-level block the cursor is in, on its own lines.
        const depth = Math.min(1, $from.depth);
        const end = depth ? $from.after(depth) : editor.state.doc.content.size;
        const offset = binding.toSource(end, -1);
        binding.editSource(offset, offset, `\n\n${text}`);
      }
      editor.commands.focus();
      return true;
    },
  );

  const insertImages = useStableCallback((images: File[]) => {
    if (!onUploadImages || readOnly) return;
    setError("");
    setUploadingImages((count) => count + images.length);
    void onUploadImages(images)
      .then((paths) => {
        if (!paths.length) return;
        if (insertSource(formatImageSnippet(paths, { isMarkdown: false })))
          suggestPackages(["graphicx"]);
      })
      .catch((failure: unknown) =>
        setError(
          failure instanceof Error
            ? failure.message
            : "Image upload failed. Try again when online.",
        ),
      )
      .finally(() =>
        setUploadingImages((count) => Math.max(0, count - images.length)),
      );
  });

  const pasteTable = useStableCallback((input: TableInput) => {
    const result = tableToLatex(input, { indent });
    if (!result || !insertSource(result.latex, { block: true })) return false;
    suggestPackages(result.packages);
    return true;
  });

  const editorProps = useMemo(
    () => ({
      attributes: {
        class: "rich-text rich-text-latex",
        "aria-label": labels?.source ?? "LaTeX document",
        "aria-multiline": "true",
        role: "textbox",
        spellcheck: "true",
      },
      handlePaste: (_view: unknown, event: ClipboardEvent) => {
        if (readOnlyRef.current || !event.clipboardData) return false;
        const html = event.clipboardData.getData("text/html");
        const text = event.clipboardData.getData("text/plain");
        if (pasteTable({ html, text })) return true;
        const images = clipboardImageFiles(event.clipboardData);
        if (images.length && onUploadImages) {
          insertImages(images);
          return true;
        }
        // LaTeX copied from source mode or elsewhere stays LaTeX.
        if (!html && latexLike.test(text)) return insertSource(text);
        return false;
      },
      handleDrop: (_view: unknown, event: DragEvent) => {
        if (readOnlyRef.current || !onUploadImages) return false;
        const images = droppedImageFiles(event.dataTransfer);
        if (!images.length) return false;
        event.preventDefault();
        insertImages(images);
        return true;
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stable callbacks
    [labels?.source, onUploadImages],
  );

  const { editor, binding } = useSourceEditor({
    file,
    format: latexFormat,
    extensions,
    readOnly,
    editorProps,
  });
  bindingRef.current = binding;

  // Comments: their anchors live in the source text.
  const threads = comments?.threads;
  const activeId = comments?.activeId;
  useEffect(() => {
    if (!editor || !binding) return;
    const update = () => {
      const ranges: SourceRange[] = [];
      for (const thread of threads ?? []) {
        const range = resolveCommentAnchor(file.text, thread);
        if (range) ranges.push({ id: thread.id, ...range });
      }
      commentsRef.current = { ranges, activeId };
      if (!editor.isDestroyed)
        refreshDecorations(editor.view.dispatch, editor.state);
    };
    update();
    // Anchors resolve once their author's edits arrive.
    file.doc.on("update", update);
    return () => file.doc.off("update", update);
  }, [editor, binding, file, threads, activeId]);

  const [history, setHistory] = useState({ undo: false, redo: false });
  useEffect(() => {
    const { undoManager } = file;
    const update = () =>
      setHistory({
        undo: undoManager.undoStack.length > 0,
        redo: undoManager.redoStack.length > 0,
      });
    update();
    undoManager.on("stack-item-added", update);
    undoManager.on("stack-item-popped", update);
    undoManager.on("stack-cleared", update);
    return () => {
      undoManager.off("stack-item-added", update);
      undoManager.off("stack-item-popped", update);
      undoManager.off("stack-cleared", update);
    };
  }, [file]);

  const selectionLines = useStableCallback(() => {
    const range = currentRange();
    return sourceLines(file.text.toString(), range.from, range.to);
  });

  function currentRange() {
    if (!binding || !editor) return { from: 0, to: 0 };
    const { from, to, empty, head } = editor.state.selection;
    if (empty) {
      const offset = binding.toSource(head);
      return { from: offset, to: offset };
    }
    return binding.sourceRange(from, to);
  }

  const addComment = useStableCallback(() => {
    if (!editor || !binding || !comments?.onAdd) return;
    let { from, to } = editor.state.selection;
    // Without a selection, comment on the cursor's paragraph.
    if (from === to) {
      const { $from } = editor.state.selection;
      from = $from.start();
      to = $from.end();
    }
    const range = binding.sourceRange(from, to);
    if (range.from === range.to) {
      setError("Select the text you want to comment on.");
      return;
    }
    setError("");
    comments.onAdd({
      ...createCommentAnchor(file.text, range.from, range.to),
      quote: commentQuote(file.text.toString().slice(range.from, range.to)),
    });
  });

  const insertSnippet = useStableCallback((snippet: LatexSnippet) => {
    setInsertForm(null);
    if (insertSource(snippet.text, { block: true }))
      suggestPackages(snippet.packages);
  });

  /** Inserts an inline atom of source and opens it for editing. */
  const insertAtom = useStableCallback(
    (kind: "math" | "ref" | "raw", raw: string, open = true) => {
      if (!editor || readOnly) return;
      const node = editor.schema.nodes.latex!.create({ kind, raw });
      const { from } = editor.state.selection;
      const tr = editor.state.tr.replaceSelectionWith(node, false);
      tr.setSelection(NodeSelection.create(tr.doc, from));
      editor.view.dispatch(tr);
      editor.commands.focus();
      if (open) requestAnimationFrame(() => openSelectedSource(editor.view));
    },
  );

  const insertDisplayMath = useStableCallback(() => {
    if (!editor || readOnly) return;
    if (insertSource("\\begin{equation}\n  \n\\end{equation}", { block: true }))
      requestAnimationFrame(() => {
        // The new equation is the block after the cursor's.
        const { $from } = editor.state.selection;
        const pos = $from.depth ? $from.before(1) : $from.pos;
        const node = editor.state.doc.nodeAt(pos);
        if (node?.type.name !== "mathBlock") return;
        editor.view.dispatch(
          editor.state.tr.setSelection(
            NodeSelection.create(editor.state.doc, pos),
          ),
        );
        openSelectedSource(editor.view);
      });
  });

  const setLink = useStableCallback((url: string) => {
    if (!editor) return;
    const chain = editor.chain().focus().extendMarkRange("link");
    if (url) chain.setMark("link", { href: url, source: escapeUrl(url) }).run();
    else chain.unsetMark("link").run();
  });

  const runCommand = useStableCallback((command: EditorCommand) => {
    if (!editor) return;
    switch (command) {
      case "undo":
        file.undoManager.undo();
        break;
      case "redo":
        file.undoManager.redo();
        break;
      case "symbols":
        setShowSymbols((open) => !open);
        break;
      case "figure":
      case "table":
        if (floatFile && !readOnly) setTimeout(() => setInsertForm(command), 0);
        break;
      case "selectAll":
        editor.commands.focus();
        editor.commands.selectAll();
        break;
      case "find":
      case "format":
      case "wrap":
        // Source mode has these.
        onToggleMode?.();
        break;
      case "cut":
      case "copy":
        editor.commands.focus();
        document.execCommand(command);
        break;
      case "paste":
        editor.commands.focus();
        void navigator.clipboard
          .readText()
          .then((text) => {
            if (latexLike.test(text)) insertSource(text);
            else editor.commands.insertContent(text);
          })
          .catch(() => setError(`Paste with ${bindingLabel("Mod+V", mac)}.`));
        break;
    }
  });

  // The workspace's view of this editor.
  const created = useRef(false);
  const snapshotRef = useRef(onSnapshot);
  snapshotRef.current = onSnapshot;
  useEffect(() => {
    if (!editor || !binding) return;
    const handle = {
      selection: currentRange,
      selectedLines: selectionLines,
      replaceSelection: (text: string) => void insertSource(text),
      addPackage: (name: string) => activePreamble.addPackage(name),
      isConnected: () => !editor.isDestroyed && editor.view.dom.isConnected,
      focus: () => editor.commands.focus(),
    };
    if (!created.current) {
      created.current = true;
      if (initialSnapshot)
        binding.selectSource(initialSnapshot.anchor, initialSnapshot.head);
    }
    onCreateEditor(handle);
    onCommands(runCommand);
    return () => {
      onCommands(null);
      const range = currentRange();
      snapshotRef.current?.({ anchor: range.from, head: range.to });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per binding
  }, [editor, binding]);

  // The status bar's line and column, and jumps from the PDF or problems.
  useEffect(() => {
    if (!editor || !binding) return;
    let frame = 0;
    const report = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const offset = binding.toSource(editor.state.selection.head);
        const source = file.text.toString();
        const lineStart = source.lastIndexOf("\n", offset - 1) + 1;
        let line = 1;
        for (
          let at = source.indexOf("\n");
          at >= 0 && at < offset;
          at = source.indexOf("\n", at + 1)
        )
          line++;
        onCursorPosition({ line, column: offset - lineStart + 1 });
      });
    };
    report();
    editor.on("selectionUpdate", report);
    return () => {
      cancelAnimationFrame(frame);
      editor.off("selectionUpdate", report);
    };
  }, [editor, binding, file, onCursorPosition]);

  useEffect(() => {
    if (!editor || !binding || !jump) return;
    const source = file.text.toString();
    if (jump.range) {
      binding.selectSource(jump.range.from);
      return;
    }
    let offset = 0;
    for (let line = 1; line < jump.line; line++) {
      const next = source.indexOf("\n", offset);
      if (next === -1) break;
      offset = next + 1;
    }
    const anchor = offset + (jump.column ?? 1) - 1;
    binding.selectSource(anchor, anchor + (jump.length ?? 0));
    editor.commands.focus();
  }, [editor, binding, file, jump]);

  function revealLine() {
    onRevealPdf?.(selectionLines().from);
  }

  const active = (name: string, attrs?: Record<string, unknown>) =>
    !!editor && editor.isActive(name, attrs);
  // Toolbar state follows the selection.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!editor) return;
    const tick = () => setTick((count) => count + 1);
    editor.on("transaction", tick);
    return () => {
      editor.off("transaction", tick);
    };
  }, [editor]);

  const headingCommand = editor?.isActive("heading")
    ? String(editor.getAttributes("heading").command ?? "section")
    : "paragraph";
  const listEnvironment = (name: string) => ({
    environment: name,
    open: `\\begin{${name}}\n${indent}`,
    close: `\\end{${name}}`,
  });

  function toggleList(name: "itemize" | "enumerate") {
    if (!editor) return;
    const inList = editor.isActive("list");
    if (inList && editor.isActive("list", { environment: name }))
      editor.chain().focus().liftListItem("item").run();
    else if (inList)
      editor
        .chain()
        .focus()
        .updateAttributes("list", listEnvironment(name))
        .run();
    else editor.chain().focus().wrapIn("list", listEnvironment(name)).run();
  }

  const canWrite = !readOnly && !!editor;
  const labelKeys = (floats ?? noFloats).labels();

  return (
    <div
      role="region"
      aria-label={labels?.region ?? "Visual editor"}
      className="bg-background flex h-full min-h-0 min-w-0 flex-col"
    >
      <PanelHeader title={labels?.title ?? filename}>
        <PanelActions label="Editor actions">
          {onToggleMode && (
            <PanelAction label="Source editor" onClick={onToggleMode}>
              <IconCode />
            </PanelAction>
          )}
          {comments?.onAdd && (
            <PanelAction label="Add comment" onClick={addComment}>
              <IconMessagePlus />
            </PanelAction>
          )}
          <PanelAction
            label="LaTeX symbols"
            disabled={!canWrite}
            aria-expanded={showSymbols}
            onClick={() => setShowSymbols((open) => !open)}
          >
            <IconMathSymbols />
          </PanelAction>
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
                      disabled={!canWrite}
                    />
                  }
                >
                  {kind === "figure" ? <IconPhotoPlus /> : <IconTablePlus />}
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80">
                  {(() => {
                    const Form =
                      kind === "figure" ? InsertFigureForm : InsertTableForm;
                    return (
                      <Form
                        context={{
                          ...(floats ?? noFloats),
                          upload: onUploadImages,
                        }}
                        indent={indent}
                        onInsert={insertSnippet}
                        onCancel={() => setInsertForm(null)}
                      />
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
              {onRevealPdf && (
                <DropdownMenuItem onClick={revealLine}>
                  Reveal in PDF
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                disabled={readOnly || !history.undo}
                onClick={() => runCommand("undo")}
              >
                Undo
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={readOnly || !history.redo}
                onClick={() => runCommand("redo")}
              >
                Redo
              </DropdownMenuItem>
              {onAskAi && (
                <DropdownMenuItem onClick={() => onAskAi(selectionLines())}>
                  Ask AI about selection
                </DropdownMenuItem>
              )}
              {onAddReference && (
                <DropdownMenuItem
                  disabled={readOnly}
                  onClick={() => onAddReference()}
                >
                  Add reference…
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() =>
                  downloadFile(
                    new Blob([file.text.toString()], {
                      type: "text/plain;charset=utf-8",
                    }),
                    filename,
                  )
                }
              >
                Download source
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </PanelActions>
      </PanelHeader>
      {canWrite && editor && (
        <FormatBar
          editor={editor}
          headingCommand={headingCommand}
          active={active}
          labelKeys={labelKeys}
          onList={toggleList}
          onInlineMath={() => insertAtom("math", "$x$")}
          onDisplayMath={insertDisplayMath}
          onCite={onAddReference ? () => onAddReference() : undefined}
          onRef={(key) => insertAtom("ref", `\\ref{${key}}`, !key)}
          onLink={setLink}
        />
      )}
      {canWrite && showSymbols && (
        <SymbolPalette
          preamble={activePreamble}
          onInsert={(symbol) =>
            insertAtom("math", `$${symbol.command}$`, false)
          }
          onClose={() => {
            setShowSymbols(false);
            editor?.commands.focus();
          }}
        />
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
        packages={neededPackages}
        preambleFile={activePreamble.filename}
        onAdd={(name) => {
          activePreamble.addPackage(name);
          setSuggestedPackages((previous) =>
            previous.filter((pkg) => pkg !== name),
          );
        }}
        onDismiss={(name) =>
          setSuggestedPackages((previous) =>
            previous.filter((pkg) => pkg !== name),
          )
        }
      />
      <div className="min-h-0 flex-1 overflow-auto">
        <EditorContent
          editor={editor}
          className="mx-auto max-w-3xl px-6 py-6 sm:px-10"
        />
      </div>
    </div>
  );
}

function FormatBar({
  editor,
  headingCommand,
  active,
  labelKeys,
  onList,
  onInlineMath,
  onDisplayMath,
  onCite,
  onRef,
  onLink,
}: {
  editor: TiptapEditor;
  headingCommand: string;
  active: (name: string, attrs?: Record<string, unknown>) => boolean;
  labelKeys: readonly string[];
  onList: (environment: "itemize" | "enumerate") => void;
  onInlineMath: () => void;
  onDisplayMath: () => void;
  onCite?: () => void;
  onRef: (key: string) => void;
  onLink: (url: string) => void;
}) {
  const [linkOpen, setLinkOpen] = useState(false);
  const shortcuts = useShortcuts();
  const [mac] = useState(isMac);
  const onHeading = (command: string) =>
    command === "paragraph"
      ? editor.chain().focus().setNode("paragraph").run()
      : editor.chain().focus().setNode("heading", { command }).run();
  const onQuote = () =>
    active("environment")
      ? editor.chain().focus().lift("environment").run()
      : editor
          .chain()
          .focus()
          .wrapIn("environment", {
            name: "quote",
            open: "\\begin{quote}\n",
            close: "\\end{quote}",
          })
          .run();
  const [url, setUrl] = useState("");
  const headingLabel =
    headingCommands.find(([command]) => command === headingCommand)?.[1] ??
    (headingCommand === "paragraph" ? "Text" : headingCommand);
  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b px-2 py-0.5">
      <PanelActions label="Formatting">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="xs"
                className="w-28 justify-start"
              />
            }
            aria-label="Text style"
          >
            {headingLabel}
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onClick={() => onHeading("paragraph")}>
              Text
            </DropdownMenuItem>
            {headingCommands.map(([command, label]) => (
              <DropdownMenuItem
                key={command}
                onClick={() => onHeading(command)}
              >
                {label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <PanelAction
          label={`Bold (${bindingLabel(shortcuts.bold || "Mod+B", mac)})`}
          aria-pressed={active("bold")}
          onClick={() => editor.chain().focus().toggleMark("bold").run()}
        >
          <IconBold />
        </PanelAction>
        <PanelAction
          label={`Italic (${bindingLabel(shortcuts.italic || "Mod+I", mac)})`}
          aria-pressed={active("italic")}
          onClick={() => editor.chain().focus().toggleMark("italic").run()}
        >
          <IconItalic />
        </PanelAction>
        <PanelAction
          label={`Monospace (${bindingLabel("Mod+E", mac)})`}
          aria-pressed={active("code")}
          onClick={() => editor.chain().focus().toggleMark("code").run()}
        >
          <IconCode />
        </PanelAction>
        <Popover
          open={linkOpen}
          onOpenChange={(open) => {
            setLinkOpen(open);
            if (open) setUrl(String(editor.getAttributes("link").href ?? ""));
          }}
        >
          <PopoverTrigger
            render={<PanelAction label="Link" aria-pressed={active("link")} />}
          >
            <IconLink />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72">
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                onLink(url.trim());
                setLinkOpen(false);
              }}
            >
              <Input
                aria-label="Link address"
                placeholder="https://"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
              />
              <Button type="submit" size="sm">
                {url.trim() ? "Apply" : "Remove"}
              </Button>
            </form>
          </PopoverContent>
        </Popover>
        <PanelAction
          label="Bulleted list"
          aria-pressed={active("list", { environment: "itemize" })}
          onClick={() => onList("itemize")}
        >
          <IconList />
        </PanelAction>
        <PanelAction
          label="Numbered list"
          aria-pressed={active("list", { environment: "enumerate" })}
          onClick={() => onList("enumerate")}
        >
          <IconListNumbers />
        </PanelAction>
        <PanelAction
          label="Quote"
          aria-pressed={active("environment")}
          onClick={onQuote}
        >
          <IconQuote />
        </PanelAction>
        <PanelAction label="Inline math" onClick={onInlineMath}>
          <IconMath />
        </PanelAction>
        <PanelAction label="Equation" onClick={onDisplayMath}>
          <IconMathFunction />
        </PanelAction>
        {onCite && (
          <Button variant="ghost" size="xs" onClick={onCite}>
            Cite
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="xs" />}
            aria-label="Cross-reference"
          >
            Ref
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-72 overflow-y-auto">
            <DropdownMenuLabel>Cross-reference</DropdownMenuLabel>
            {labelKeys.map((key) => (
              <DropdownMenuItem key={key} onClick={() => onRef(key)}>
                {key}
              </DropdownMenuItem>
            ))}
            {labelKeys.length > 0 && <DropdownMenuSeparator />}
            <DropdownMenuItem onClick={() => onRef("")}>
              Type a label…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PanelActions>
    </div>
  );
}
