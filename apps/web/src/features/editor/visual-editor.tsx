import { Editor, getSchema } from "@tiptap/core";
import { Toolbar, ToolbarButton } from "@ui-sdk/solid/toolbar";
import { createSignal, onSettled } from "solid-js";

import type { CollaborativeFile } from "#/features/collaboration/file";
import { cachedLatexMacros } from "#/features/editor/math/preview";
import { SourceBinding } from "#/features/rich-text/binding";
import { markdownEditorExtensions } from "#/features/rich-text/extensions";
import { markdownFormat } from "#/features/rich-text/formats";
import { MarkdownMention } from "#/features/rich-text/markdown/schema";
import type { SourceEditing } from "#/features/rich-text/source-views";

type Mark = "bold" | "italic" | "code";

export default function VisualEditor(props: {
  file: CollaborativeFile;
  path: string;
  onError: (message: string) => void;
}) {
  let host: HTMLDivElement | undefined;
  let editor: Editor | undefined;
  let binding: SourceBinding | undefined;
  const [canWrite, setCanWrite] = createSignal(false);
  const [marks, setMarks] = createSignal<ReadonlySet<Mark>>(new Set());

  function updateMarks() {
    const active = new Set<Mark>();
    for (const mark of ["bold", "italic", "code"] as const) {
      if (editor?.isActive(mark)) active.add(mark);
    }
    setMarks(active);
  }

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
    const extensions = markdownEditorExtensions({
      editing,
      undoManager: file.undoManager,
      placeholder: "Write here…",
      mention: MarkdownMention,
    });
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
        class="border-divider flex gap-2 border-b p-2"
        aria-label="Formatting"
      >
        <ToolbarButton
          class="secondary"
          disabled={!canWrite()}
          aria-pressed={marks().has("bold") ? "true" : "false"}
          onClick={() => toggle("bold")}
        >
          Bold
        </ToolbarButton>
        <ToolbarButton
          class="secondary"
          disabled={!canWrite()}
          aria-pressed={marks().has("italic") ? "true" : "false"}
          onClick={() => toggle("italic")}
        >
          Italic
        </ToolbarButton>
        <ToolbarButton
          class="secondary"
          disabled={!canWrite()}
          aria-pressed={marks().has("code") ? "true" : "false"}
          onClick={() => toggle("code")}
        >
          Code
        </ToolbarButton>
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
