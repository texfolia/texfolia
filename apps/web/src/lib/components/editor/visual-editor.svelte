<script lang="ts">
  import { Editor as TiptapEditor } from "@tiptap/core";
  import { onMount } from "svelte";
  import * as Y from "yjs";

  import { extractLatexMacros } from "#lib/editor/math/math.ts";
  import {
    latexEditorExtensions,
    markdownEditorExtensions,
  } from "#lib/editor/rich-text/extensions.ts";
  import { sourceFormatFor } from "#lib/editor/rich-text/formats.ts";
  import { markdownExtensions } from "#lib/editor/rich-text/markdown/schema.ts";
  import type { VisualMode } from "#lib/editor/rich-text/visual-mode.ts";
  import type { SourceSelectionRange } from "#lib/editor/source-annotations.ts";

  import type { EditorActions } from "./editor-actions.ts";

  import styles from "./visual-editor.module.css";

  let {
    mode,
    content,
    readOnly = false,
    onChange,
    onLocate,
    onReview,
    onRegisterActions,
  }: {
    mode: VisualMode;
    content: string;
    readOnly?: boolean;
    onChange?: (next: string) => void;
    onLocate?: (line: number) => void;
    onReview?: (
      kind: "comment" | "suggestion",
      range: SourceSelectionRange,
    ) => void;
    onRegisterActions?: (handlers: EditorActions | null) => void;
  } = $props();

  let host: HTMLDivElement | undefined = $state();
  let editor: TiptapEditor | null = null;
  let lastSerialized = "";

  onMount(() => {
    if (!host) return;
    lastSerialized = content;
    const format = sourceFormatFor(mode);
    const ydoc = new Y.Doc();
    const ytext = ydoc.getText("visual");
    ytext.insert(0, content);
    const undoManager = new Y.UndoManager(ytext);

    const editing = {
      edit: (
        pos: number,
        node: import("@tiptap/pm/model").Node,
        raw: string,
      ) => {
        if (!editor) return;
        const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          raw,
        });
        editor.view.dispatch(tr);
      },
      readOnly: () => readOnly,
      macros: () =>
        mode === "latex" ? extractLatexMacros(lastSerialized) : {},
    };

    const mentionExt = markdownExtensions.find((e) => e.name === "mention");
    const extensions =
      mode === "markdown" && mentionExt
        ? markdownEditorExtensions({
            editing,
            undoManager,
            placeholder: "Start writing…",
            mention: mentionExt,
          })
        : latexEditorExtensions({
            editing,
            undoManager,
            placeholder: "Start writing LaTeX…",
          });

    const ed = new TiptapEditor({
      element: host,
      editable: !readOnly,
      extensions,
      onUpdate: ({ editor: instance }) => {
        const serialized = format.serialize(instance.state.doc);
        if (serialized !== lastSerialized) {
          lastSerialized = serialized;
          onChange?.(serialized);
        }
      },
    });
    const parsedDoc = format.parse(content, ed.schema);
    ed.commands.setContent(parsedDoc.toJSON(), { emitUpdate: false });
    editor = ed;

    const actions: EditorActions = {
      ...(!readOnly
        ? {
            bold: {
              run: () => {
                ed.chain().focus().toggleMark("bold").run();
              },
              pressed: () => ed.isActive("bold"),
            },
            italic: {
              run: () => {
                ed.chain().focus().toggleMark("italic").run();
              },
              pressed: () => ed.isActive("italic"),
            },
            code: {
              run: () => {
                ed.chain().focus().toggleMark("code").run();
              },
              pressed: () => ed.isActive("code"),
            },
            paragraph: {
              run: () => {
                ed.chain().focus().setNode("paragraph").run();
              },
              pressed: () => ed.isActive("paragraph"),
            },
            section: {
              run: () => {
                ed.chain()
                  .focus()
                  .toggleNode("heading", "paragraph", { level: 1 })
                  .run();
              },
              pressed: () => ed.isActive("heading", { level: 1 }),
            },
            subsection: {
              run: () => {
                ed.chain()
                  .focus()
                  .toggleNode("heading", "paragraph", { level: 2 })
                  .run();
              },
              pressed: () => ed.isActive("heading", { level: 2 }),
            },
            bullets: {
              run: () => {
                ed.chain().focus().toggleWrap("bulletList").run();
              },
              pressed: () => ed.isActive("bulletList"),
            },
            numbering: {
              run: () => {
                ed.chain().focus().toggleWrap("orderedList").run();
              },
              pressed: () => ed.isActive("orderedList"),
            },
          }
        : {}),
      ...(mode === "latex" && onLocate
        ? {
            locate: {
              run: () => {
                onLocate(1);
              },
            },
          }
        : {}),
      ...(onReview
        ? {
            comment: {
              run: () => {
                const { from, to } = ed.state.selection;
                const text = ed.state.doc.textBetween(from, to, "\n");
                onReview("comment", {
                  source: lastSerialized,
                  from: 0,
                  to: Math.min(text.length, lastSerialized.length),
                });
              },
            },
          }
        : {}),
      ...(!readOnly && onReview
        ? {
            suggest: {
              run: () => {
                const { from, to } = ed.state.selection;
                const text = ed.state.doc.textBetween(from, to, "\n");
                onReview("suggestion", {
                  source: lastSerialized,
                  from: 0,
                  to: Math.min(text.length, lastSerialized.length),
                });
              },
            },
          }
        : {}),
    };
    onRegisterActions?.(actions);

    return () => {
      onRegisterActions?.(null);
      ed.destroy();
      ydoc.destroy();
      editor = null;
    };
  });

  $effect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  });

  $effect(() => {
    if (!editor || content === lastSerialized) return;
    lastSerialized = content;
    const format = sourceFormatFor(mode);
    editor.commands.setContent(format.parse(content, editor.schema).toJSON(), {
      emitUpdate: false,
    });
  });
</script>

<div class="{styles.surface} h-full overflow-auto">
  <div bind:this={host} class={styles.editor}></div>
</div>
