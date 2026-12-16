import { FilePenLine, MessageSquarePlus } from "@lucide/solid";
import { Editor, getSchema } from "@tiptap/core";
import { Toggle } from "@ui-sdk/solid/toggle";
import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/solid/toolbar";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
} from "solid-js";

import type { SourceReveal } from "~/components/editor/source-editor";
import type { CollaborativeFile } from "~/lib/collaboration/file";
import { createAnchor } from "~/lib/comments/anchor";
import { cachedLatexMacros } from "~/lib/editor/math/preview";
import { SourceBinding } from "~/lib/rich-text/binding";
import { markdownEditorExtensions } from "~/lib/rich-text/extensions";
import { markdownFormat } from "~/lib/rich-text/formats";
import { MarkdownMention } from "~/lib/rich-text/markdown/schema";
import {
  ReviewHighlights,
  setRichTextReviewHighlights,
} from "~/lib/rich-text/review-extension";
import type { SourceEditing } from "~/lib/rich-text/source-views";
import { useProject } from "~/providers/project-provider";

type Mark = "bold" | "italic" | "code";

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

export default function VisualEditor(props: {
  file: CollaborativeFile;
  path: string;
  reveal?: SourceReveal;
  onError: (message: string) => void;
}) {
  const project = useProject();
  let host: HTMLDivElement | undefined;
  let editor: Editor | undefined;
  let binding: SourceBinding | undefined;
  const [canWrite, setCanWrite] = createSignal(false);
  const [marks, setMarks] = createSignal<ReadonlySet<Mark>>(new Set());

  const fileReviewThreads = createMemo(() =>
    project
      .reviewThreads()
      .filter((t) => t.nodeId === props.file.nodeId && t.status === "open"),
  );

  function updateMarks() {
    const active = new Set<Mark>();
    for (const mark of ["bold", "italic", "code"] as const) {
      if (editor?.isActive(mark)) active.add(mark);
    }
    setMarks(active);
  }

  function syncReviewDecorations() {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(
      setRichTextReviewHighlights(editor.state.tr, {
        threads: fileReviewThreads(),
        selectedId: project.selectedReviewThreadId(),
      }),
    );
  }

  function captureSelectionAnchor(fallbackToBlock: boolean) {
    if (!editor || !binding) return undefined;
    const source = props.file.text.toString();
    const { from, to } = editor.state.selection;
    if (from !== to) {
      const range = binding.sourceRange(from, to);
      return range.from < range.to
        ? createAnchor(source, range.from, range.to)
        : undefined;
    }
    if (!fallbackToBlock) return undefined;
    const $from = editor.state.selection.$from;
    const blockFrom = $from.start();
    const blockTo = $from.end();
    if (blockFrom >= blockTo) return undefined;
    const range = binding.sourceRange(blockFrom, blockTo);
    return range.from < range.to
      ? createAnchor(source, range.from, range.to)
      : undefined;
  }

  createEffect(
    () => ({
      threads: fileReviewThreads(),
      selectedId: project.selectedReviewThreadId(),
    }),
    () => {
      syncReviewDecorations();
    },
  );

  createEffect(
    () => props.reveal,
    (target) => {
      if (!target || !binding) return;
      const offset = lineOffset(props.file.text.toString(), target.line);
      binding.selectSource(offset);
    },
  );

  onSettled(() => {
    const element = host;
    if (!element) return;
    const file = props.file;
    const readOnly = () => !file.getStatus().canWrite;
    const format = markdownFormat;
    const editing: SourceEditing = {
      readOnly,
      macros: cachedLatexMacros(() => file.text.toString()),
      edit: (position, node, raw) => {
        const range = binding?.sourceRange(position, position + node.nodeSize);
        if (range) binding?.editSource(range.from, range.to, raw);
      },
    };
    const extensions = [
      ...markdownEditorExtensions({
        editing,
        undoManager: file.undoManager,
        placeholder: "Write here…",
        mention: MarkdownMention,
      }),
      ReviewHighlights.configure({
        getBinding: () => binding,
        getSourceText: () => file.text.toString(),
        onSelect: (id) => project.selectReviewThread(id),
      }),
    ];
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
        editor.on("transaction", updateMarks);
        setCanWrite(!readOnly());
        syncReviewDecorations();
        unsubscribe = file.subscribe(() => {
          if (!editor || editor.isEditable === !readOnly()) return;
          editor.setEditable(!readOnly());
          setCanWrite(!readOnly());
        });
      })
      .catch((error: unknown) => {
        if (!cancelled)
          props.onError(
            error instanceof Error
              ? error.message
              : "Could not open visual mode.",
          );
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
      binding?.destroy();
      editor?.destroy();
    };
  });

  function toggle(mark: Mark) {
    editor?.chain().focus().toggleMark(mark).run();
  }

  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-auto">
      <Toolbar
        class="border-divider flex flex-wrap items-center gap-2 border-b p-2"
        aria-label="Formatting"
      >
        <For
          each={
            [
              { mark: "bold", label: "Bold" },
              { mark: "italic", label: "Italic" },
              { mark: "code", label: "Code" },
            ] as const
          }
        >
          {(item) => (
            <Toggle
              disabled={!canWrite()}
              pressed={marks().has(item.mark)}
              onPressedChange={() => toggle(item.mark)}
            >
              {item.label}
            </Toggle>
          )}
        </For>
        <Show when={project.state.canReview}>
          <ToolbarSeparator />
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
            <MessageSquarePlus class="size-3.5" aria-hidden="true" />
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
            <FilePenLine class="size-3.5" aria-hidden="true" />
            <span>Suggest</span>
          </ToolbarButton>
        </Show>
      </Toolbar>
      <div
        class="visual-source flex-1 px-5 py-4"
        ref={(element) => {
          host = element;
        }}
      />
    </div>
  );
}
