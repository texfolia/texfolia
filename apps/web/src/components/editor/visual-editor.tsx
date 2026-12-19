import { Editor, getSchema } from "@tiptap/core";
import { Selection, TextSelection } from "@tiptap/pm/state";
import { createEffect, createSignal, onSettled, Show } from "solid-js";

import type { CollaborativeFile } from "~/lib/collaboration/file";
import { cachedLatexMacros } from "~/lib/editor/math/preview";
import {
  setSourceAnnotations,
  SourceAnnotations,
} from "~/lib/editor/rich-text/annotations";
import { SourceBinding } from "~/lib/editor/rich-text/binding";
import {
  latexEditorExtensions,
  markdownEditorExtensions,
} from "~/lib/editor/rich-text/extensions";
import { sourceFormatFor } from "~/lib/editor/rich-text/formats";
import { MarkdownMention } from "~/lib/editor/rich-text/markdown/schema";
import type { SourceEditing } from "~/lib/editor/rich-text/source-views";
import type { VisualMode } from "~/lib/editor/rich-text/visual-mode";
import type {
  EditorAnnotations,
  SourceSelectionRange,
} from "~/lib/editor/source-annotations";

import type { EditorActionProps } from "./editor-actions";
import type { SourceReveal } from "./source-editor";

import richText from "./visual-editor.module.css";

type Mark = "bold" | "italic" | "code";

const markNames = ["bold", "italic", "code"] as const;

function lineOffset(text: string, line: number) {
  if (line <= 1) return 0;
  let current = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      current++;
      if (current === line) return i + 1;
    }
  }
  return text.length;
}

export default function VisualEditor(
  props: EditorActionProps & {
    file: CollaborativeFile;
    path: string;
    mode: VisualMode;
    reveal?: SourceReveal;
    onError: (message: string) => void;
    onLocate?: (line: number) => void;
    annotations?: EditorAnnotations;
  },
) {
  let host: HTMLDivElement | undefined;
  let editor: Editor | undefined;
  let binding: SourceBinding | undefined;
  const [hasEditor, setHasEditor] = createSignal(false);
  const [canWrite, setCanWrite] = createSignal(false);
  const [canFormat, setCanFormat] = createSignal(false);
  const [canStyleBlock, setCanStyleBlock] = createSignal(false);
  const [openError, setOpenError] = createSignal("");
  const [marks, setMarks] = createSignal<ReadonlySet<Mark>>(new Set());
  const [blockKind, setBlockKind] = createSignal<string>("paragraph");

  function updateFormattingState() {
    const current = editor;
    if (!current || current.isDestroyed) return;
    const { selection } = current.state;
    const { $from, $to } = selection;
    const inText =
      selection instanceof TextSelection && $from.parent.isTextblock;
    setCanFormat(inText);
    setCanStyleBlock(inText && $from.sameParent($to));
    const active = new Set<Mark>();
    for (const mark of markNames) {
      if (current.isActive(mark)) active.add(mark);
    }
    setMarks(active);
    const parent = $from.parent;
    if (parent.type.name === "heading") {
      if (props.mode === "latex") {
        setBlockKind(`heading:${String(parent.attrs.command ?? "section")}`);
      } else {
        const hashes = String(parent.attrs.marker ?? "# ").trim().length;
        setBlockKind(`heading:${hashes}`);
      }
    } else {
      setBlockKind(parent.type.name);
    }
  }

  function syncAnnotations() {
    if (!editor || editor.isDestroyed || !props.annotations) return;
    editor.view.dispatch(
      setSourceAnnotations(editor.state.tr, props.annotations.resolve),
    );
  }

  function revealLine(target: SourceReveal) {
    binding?.selectSource(lineOffset(props.file.text.toString(), target.line));
  }

  function captureSelection(
    fallbackToBlock: boolean,
  ): SourceSelectionRange | undefined {
    if (!editor || !binding) return undefined;
    const source = props.file.text.toString();
    const { from, to } = editor.state.selection;
    if (from !== to) {
      const range = binding.sourceRange(from, to);
      return range.from < range.to
        ? { source, from: range.from, to: range.to }
        : undefined;
    }
    if (!fallbackToBlock) return undefined;
    const $from = editor.state.selection.$from;
    const blockFrom = $from.start();
    const blockTo = $from.end();
    if (blockFrom >= blockTo) return undefined;
    const range = binding.sourceRange(blockFrom, blockTo);
    return range.from < range.to
      ? { source, from: range.from, to: range.to }
      : undefined;
  }

  createEffect(
    () => props.annotations?.version(),
    () => {
      syncAnnotations();
    },
  );

  createEffect(
    () => props.reveal,
    (target) => {
      if (target) revealLine(target);
    },
  );

  onSettled(() => {
    const element = host;
    if (!element) return;
    const file = props.file;
    const mode = props.mode;
    const readOnly = () => !file.getStatus().canWrite;
    const format = sourceFormatFor(mode);
    const editing: SourceEditing = {
      readOnly,
      macros: cachedLatexMacros(() => file.text.toString()),
      edit: (position, node, raw) => {
        const range = binding?.sourceRange(position, position + node.nodeSize);
        if (range) binding?.editSource(range.from, range.to, raw);
      },
    };
    const baseExtensions =
      mode === "latex"
        ? latexEditorExtensions({
            editing,
            undoManager: file.undoManager,
            placeholder: "Write LaTeX…",
          })
        : markdownEditorExtensions({
            editing,
            undoManager: file.undoManager,
            placeholder: "Write here…",
            mention: MarkdownMention,
          });
    const extensions = props.annotations
      ? [
          ...baseExtensions,
          SourceAnnotations.configure({
            getBinding: () => binding,
            getSourceText: () => file.text.toString(),
            onSelect: (id) => props.annotations?.onSelect?.(id),
          }),
        ]
      : baseExtensions;

    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    void file
      .whenReady()
      .then(() => {
        if (cancelled) return;
        const source = file.text.toString();
        editor = new Editor({
          element,
          extensions,
          content: format.parse(source, getSchema(extensions)).toJSON(),
          editable: !readOnly(),
          editorProps: {
            attributes: {
              "aria-label": `Visual editor for ${props.path}`,
              "aria-multiline": "true",
              role: "textbox",
            },
          },
        });
        binding = new SourceBinding(editor, file, format, undefined, source);
        setHasEditor(true);
        if (props.reveal) revealLine(props.reveal);
        else {
          const selection = Selection.findFrom(
            editor.state.doc.resolve(0),
            1,
            true,
          );
          if (selection && !editor.state.selection.eq(selection)) {
            editor.view.dispatch(editor.state.tr.setSelection(selection));
          }
        }
        editor.on("transaction", updateFormattingState);
        setCanWrite(!readOnly());
        updateFormattingState();
        syncAnnotations();
        unsubscribe = file.subscribe(() => {
          if (!editor || editor.isEditable === !readOnly()) return;
          editor.setEditable(!readOnly());
          setCanWrite(!readOnly());
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message =
          error instanceof Error
            ? error.message
            : "Could not open visual mode.";
        setOpenError(message);
        props.onError(message);
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
      binding?.destroy();
      editor?.destroy();
    };
  });

  function toggleMark(mark: Mark) {
    if (!canWrite() || !canFormat()) return;
    editor?.chain().focus().toggleMark(mark).run();
  }

  function setParagraphBlock() {
    const current = editor;
    if (!current || !canWrite() || !canStyleBlock()) return;
    const { state, view } = current;
    const { $from } = state.selection;
    const parent = $from.parent;
    if (parent.type.name === "paragraph") return;
    const paragraph = state.schema.nodes.paragraph;
    const container = $from.node($from.depth - 1);
    const index = $from.index($from.depth - 1);
    if (
      !paragraph ||
      !container.canReplaceWith(index, index + 1, paragraph, parent.marks)
    )
      return;
    view.dispatch(
      state.tr.setNodeMarkup($from.before(), paragraph, {
        gap: parent.attrs.gap,
      }),
    );
    view.focus();
  }

  function setHeadingBlock(level: 2 | 3) {
    const current = editor;
    if (!current || !canWrite() || !canStyleBlock()) return;
    const { state, view } = current;
    const { $from } = state.selection;
    const parent = $from.parent;
    const heading = state.schema.nodes.heading;
    const container = $from.node($from.depth - 1);
    const index = $from.index($from.depth - 1);
    if (
      !heading ||
      !container.canReplaceWith(index, index + 1, heading, parent.marks)
    )
      return;
    const attrs =
      props.mode === "latex"
        ? {
            command: level === 2 ? "section" : "subsection",
            star: "",
            short: "",
            suffix: "",
            gap: parent.attrs.gap ?? "\n\n",
          }
        : {
            marker: `${"#".repeat(level)} `,
            gap: parent.attrs.gap ?? "\n\n",
          };
    view.dispatch(state.tr.setNodeMarkup($from.before(), heading, attrs));
    view.focus();
  }

  function insertListBlock(ordered: boolean) {
    const current = editor;
    if (!current || !canWrite() || !canStyleBlock()) return;
    const { state, view } = current;
    const { $from } = state.selection;
    const parent = $from.parent;
    if (props.mode === "markdown") {
      const item = state.schema.nodes.item;
      if (!item) return;
      view.dispatch(
        state.tr.setNodeMarkup($from.before(), item, {
          indent: "",
          marker: ordered ? "1. " : "- ",
          gap: parent.attrs.gap ?? "\n",
        }),
      );
      view.focus();
      return;
    }
    const list = state.schema.nodes.list;
    const item = state.schema.nodes.item;
    const paragraph = state.schema.nodes.paragraph;
    const container = $from.node($from.depth - 1);
    const index = $from.index($from.depth - 1);
    if (
      !list ||
      !item ||
      !paragraph ||
      !container.canReplaceWith(index, index + 1, list)
    )
      return;
    const envName = ordered ? "enumerate" : "itemize";
    const listNode = list.create(
      {
        environment: envName,
        open: `\\begin{${envName}}`,
        close: `\\end{${envName}}`,
        gap: parent.attrs.gap ?? "\n\n",
      },
      [
        item.create({ prefix: "\n  \\item " }, [
          paragraph.create({ gap: "\n" }, parent.content),
        ]),
      ],
    );
    const from = $from.before();
    const to = $from.after();
    view.dispatch(state.tr.replaceWith(from, to, listNode));
    view.focus();
  }

  const canApplyMarks = () => canWrite() && canFormat();
  const canApplyBlock = () => canWrite() && canStyleBlock();
  const heading = (level: 2 | 3) =>
    blockKind() ===
    (props.mode === "latex"
      ? level === 2
        ? "heading:section"
        : "heading:subsection"
      : `heading:${level}`);

  onSettled(() =>
    props.registerActions?.({
      bold: {
        enabled: canApplyMarks,
        pressed: () => marks().has("bold"),
        run: () => toggleMark("bold"),
      },
      italic: {
        enabled: canApplyMarks,
        pressed: () => marks().has("italic"),
        run: () => toggleMark("italic"),
      },
      code: {
        enabled: canApplyMarks,
        pressed: () => marks().has("code"),
        run: () => toggleMark("code"),
      },
      paragraph: {
        enabled: canApplyBlock,
        pressed: () => blockKind() === "paragraph",
        run: setParagraphBlock,
      },
      section: {
        enabled: canApplyBlock,
        pressed: () => heading(2),
        run: () => setHeadingBlock(2),
      },
      subsection: {
        enabled: canApplyBlock,
        pressed: () => heading(3),
        run: () => setHeadingBlock(3),
      },
      bullets: { enabled: canApplyBlock, run: () => insertListBlock(false) },
      numbering: { enabled: canApplyBlock, run: () => insertListBlock(true) },
      locate: {
        enabled: () =>
          hasEditor() && props.mode === "latex" && Boolean(props.onLocate),
        run: () => {
          if (editor && binding)
            props.onLocate?.(
              binding.cursorPosition(editor.state.selection.head).line,
            );
        },
      },
      comment: {
        enabled: () => hasEditor() && Boolean(props.onReview),
        run: () => props.onReview?.("comment", captureSelection(false)),
      },
      suggest: {
        enabled: () => hasEditor() && Boolean(props.onReview),
        run: () => props.onReview?.("suggestion", captureSelection(true)),
      },
    }),
  );

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <Show when={openError()}>
        <p role="alert" class="text-destructive m-4 text-sm">
          {openError()}
        </p>
      </Show>
      <div
        class={[richText.visualSource, "pb-16"]}
        ref={(element) => {
          host = element;
        }}
      />
    </div>
  );
}
