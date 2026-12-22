<script lang="ts">
  import { Editor as TiptapEditor } from "@tiptap/core";
  import { onMount } from "svelte";

  import type { CollabSession } from "#lib/editor/collab-session.ts";
  import { extractLatexMacros } from "#lib/editor/math/math.ts";
  import {
    setSourceAnnotations,
    SourceAnnotations,
  } from "#lib/editor/rich-text/annotations.ts";
  import { SourceBinding } from "#lib/editor/rich-text/binding.ts";
  import {
    latexEditorExtensions,
    markdownEditorExtensions,
  } from "#lib/editor/rich-text/extensions.ts";
  import { sourceFormatFor } from "#lib/editor/rich-text/formats.ts";
  import { markdownExtensions } from "#lib/editor/rich-text/markdown/schema.ts";
  import type { VisualMode } from "#lib/editor/rich-text/visual-mode.ts";
  import type {
    SourceAnnotationResolver,
    SourceSelectionRange,
  } from "#lib/editor/source-annotations.ts";

  import type { EditorActions } from "./editor-actions.ts";

  import styles from "./visual-editor.module.css";

  let {
    mode,
    session,
    initialSelection,
    resolveAnnotations,
    resolveImage,
    onSelectAnnotation,
    readOnly = false,
    onLocate,
    onReview,
    onRegisterActions,
  }: {
    mode: VisualMode;
    session: CollabSession;
    initialSelection?: { anchor: number; head: number };
    resolveImage: (path: string) => string | undefined;
    resolveAnnotations: SourceAnnotationResolver | null;
    onSelectAnnotation?: (id: string) => void;
    readOnly?: boolean;
    onLocate?: (line: number) => void;
    onReview?: (
      kind: "comment" | "suggestion",
      range: SourceSelectionRange,
    ) => void;
    onRegisterActions?: (handlers: EditorActions | null) => void;
  } = $props();

  let host: HTMLDivElement | undefined = $state();
  let editor: TiptapEditor | null = $state.raw(null);
  let binding: SourceBinding | undefined;

  export function sourceSelection() {
    if (!editor || !binding) return;
    const { anchor, head } = editor.state.selection;
    return { anchor: binding.toSource(anchor), head: binding.toSource(head) };
  }

  export function insertText(snippet: string) {
    if (!editor || !binding || readOnly) return;
    const { from, to } = editor.state.selection;
    const range = binding.sourceRange(from, to);
    binding.editSource(range.from, range.to, snippet);
    editor.commands.focus();
  }

  export function jumpToLine(line: number) {
    if (!binding) return;
    const offset = session.ytext
      .toString()
      .split("\n")
      .slice(0, line - 1)
      .reduce((total, part) => total + part.length + 1, 0);
    binding.selectSource(Math.min(offset, session.ytext.length));
    editor?.commands.focus();
  }

  function review(kind: "comment" | "suggestion") {
    if (!editor || !binding) return;
    const { from, to, $from: start, empty } = editor.state.selection;
    const range = binding.sourceRange(
      empty ? start.start() : from,
      empty ? start.end() : to,
    );
    onReview?.(kind, { source: session.ytext.toString(), ...range });
  }

  onMount(() => {
    if (!host) return;
    const format = sourceFormatFor(mode);
    const { doc, ytext: text, undoManager } = session;
    const content = text.toString();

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
      imageUrl: (path: string) => resolveImage(path),
      macros: () =>
        mode === "latex" ? extractLatexMacros(text.toString()) : {},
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
      extensions: [
        ...extensions,
        SourceAnnotations.configure({
          getBinding: () => binding,
          getSourceText: () => text.toString(),
          onSelect: (id) => onSelectAnnotation?.(id),
        }),
      ],
      editorProps: { attributes: { "aria-label": "Visual editor" } },
    });
    const parsedDoc = format.parse(content, ed.schema);
    ed.commands.setContent(parsedDoc.toJSON(), { emitUpdate: false });
    binding = new SourceBinding(
      ed,
      { doc, text, undoManager },
      format,
      800,
      content,
      0,
    );
    editor = ed;
    if (initialSelection)
      binding.selectSource(initialSelection.anchor, initialSelection.head);

    const actions: EditorActions = {
      ...(readOnly ? {} : { insertText }),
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
                const selection = sourceSelection();
                if (selection) {
                  onLocate(
                    text.toString().slice(0, selection.head).split("\n").length,
                  );
                }
              },
            },
          }
        : {}),
      ...(onReview
        ? {
            comment: {
              run: () => {
                review("comment");
              },
            },
          }
        : {}),
      ...(!readOnly && onReview
        ? {
            suggest: {
              run: () => {
                review("suggestion");
              },
            },
          }
        : {}),
    };
    onRegisterActions?.(actions);

    return () => {
      onRegisterActions?.(null);
      binding?.destroy();
      binding = undefined;
      ed.destroy();
      editor = null;
    };
  });

  $effect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  });

  $effect(() => {
    const resolver = resolveAnnotations;
    if (editor)
      editor.view.dispatch(setSourceAnnotations(editor.state.tr, resolver));
  });
</script>

<div class="{styles.surface} h-full overflow-auto">
  <div bind:this={host} class={styles.editor}></div>
</div>
