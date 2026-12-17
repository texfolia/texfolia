import {
  Bold,
  Code,
  FileOutput,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Pilcrow,
} from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { Editor, getSchema } from "@tiptap/core";
import { Toggle, ToggleGroup, ToggleIcon } from "@ui-sdk/solid/toggle";
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarSeparator,
} from "@ui-sdk/solid/toolbar";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";

import type { SourceReveal } from "~/components/editor/source-editor";
import { DockPanelTools } from "~/components/ui/dock/dock";
import type { CollaborativeFile } from "~/lib/collaboration/file";
import { cachedLatexMacros } from "~/lib/editor/math/preview";
import type {
  EditorAnnotations,
  SourceSelectionRange,
} from "~/lib/editor/source-annotations";
import {
  setSourceAnnotations,
  SourceAnnotations,
} from "~/lib/rich-text/annotations";
import { SourceBinding } from "~/lib/rich-text/binding";
import {
  latexEditorExtensions,
  markdownEditorExtensions,
} from "~/lib/rich-text/extensions";
import { sourceFormatFor } from "~/lib/rich-text/formats";
import { MarkdownMention } from "~/lib/rich-text/markdown/schema";
import type { SourceEditing } from "~/lib/rich-text/source-views";
import type { VisualMode } from "~/lib/rich-text/visual-mode";

import richText from "~/styles/rich-text.module.css";
import workspace from "~/styles/workspace.module.css";

type Mark = "bold" | "italic" | "code";

const markTools = [
  { mark: "bold", label: "Bold", icon: Bold },
  { mark: "italic", label: "Italic", icon: Italic },
  { mark: "code", label: "Code", icon: Code },
] as const;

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
  mode: VisualMode;
  reveal?: SourceReveal;
  onError: (message: string) => void;
  onLocate?: (line: number) => void;
  annotations?: EditorAnnotations;
  renderToolbarExtra?: (
    getSelection: (
      fallbackToBlock: boolean,
    ) => SourceSelectionRange | undefined,
    separator?: boolean,
  ) => JSX.Element;
}) {
  let host: HTMLDivElement | undefined;
  let editor: Editor | undefined;
  let binding: SourceBinding | undefined;
  const [canWrite, setCanWrite] = createSignal(false);
  const [marks, setMarks] = createSignal<ReadonlySet<Mark>>(new Set());
  const [blockKind, setBlockKind] = createSignal<string>("paragraph");

  function updateFormattingState() {
    const current = editor;
    if (!current || current.isDestroyed) return;
    const active = new Set<Mark>();
    for (const { mark } of markTools) {
      if (current.isActive(mark)) active.add(mark);
    }
    setMarks(active);
    const parent = current.state.selection.$from.parent;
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
      if (!target || !binding) return;
      const offset = lineOffset(props.file.text.toString(), target.line);
      binding.selectSource(offset);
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

  function applyMarks(next: Mark[]) {
    const current = editor;
    if (!current || !canWrite()) return;
    const prev = marks();
    const nextSet = new Set(next);
    const chain = current.chain().focus();
    for (const { mark } of markTools) {
      if (prev.has(mark) !== nextSet.has(mark)) chain.toggleMark(mark);
    }
    chain.run();
  }

  function applyBlockStyle(next: string[]) {
    const chosen = next[0];
    if (chosen === "paragraph") setParagraphBlock();
    else if (chosen === "h2") setHeadingBlock(2);
    else if (chosen === "h3") setHeadingBlock(3);
  }

  function setParagraphBlock() {
    const current = editor;
    if (!current || !canWrite()) return;
    const { state, view } = current;
    const { $from } = state.selection;
    const parent = $from.parent;
    if (parent.type.name === "paragraph") return;
    if (!state.schema.nodes.paragraph) return;
    view.dispatch(
      state.tr.setNodeMarkup($from.before(), state.schema.nodes.paragraph, {
        gap: parent.attrs.gap,
      }),
    );
    view.focus();
  }

  function setHeadingBlock(level: 2 | 3) {
    const current = editor;
    if (!current || !canWrite()) return;
    const { state, view } = current;
    const { $from } = state.selection;
    const parent = $from.parent;
    const heading = state.schema.nodes.heading;
    if (!heading) return;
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
    if (!current || !canWrite()) return;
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
    if (!list || !item || !paragraph) return;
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

  const activeBlockStyle = () => {
    const kind = blockKind();
    if (kind === "paragraph") return ["paragraph"];
    if (
      props.mode === "latex" ? kind === "heading:section" : kind === "heading:2"
    )
      return ["h2"];
    if (
      props.mode === "latex"
        ? kind === "heading:subsection"
        : kind === "heading:3"
    )
      return ["h3"];
    return [];
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <DockPanelTools>
        <Toolbar class={workspace.fileTools} aria-label="Visual formatting">
          <ToggleGroup
            multiple
            aria-label="Text formatting"
            disabled={!canWrite()}
            value={[...marks()]}
            onValueChange={applyMarks}
          >
            <For each={markTools}>
              {(item) => {
                const Icon = item.icon;
                return (
                  <Toggle
                    value={item.mark}
                    title={item.label}
                    aria-label={item.label}
                  >
                    <ToggleIcon>
                      <Icon class="size-3.5" aria-hidden="true" />
                    </ToggleIcon>
                  </Toggle>
                );
              }}
            </For>
          </ToggleGroup>
          <ToolbarSeparator />
          <ToggleGroup
            aria-label="Block style"
            deselectable={false}
            disabled={!canWrite()}
            value={activeBlockStyle()}
            onValueChange={applyBlockStyle}
          >
            <Toggle value="paragraph" title="Paragraph" aria-label="Paragraph">
              <ToggleIcon>
                <Pilcrow class="size-3.5" aria-hidden="true" />
              </ToggleIcon>
            </Toggle>
            <Toggle
              value="h2"
              title={props.mode === "latex" ? "Section" : "Heading 2"}
              aria-label={props.mode === "latex" ? "Section" : "Heading 2"}
            >
              <ToggleIcon>
                <Heading2 class="size-3.5" aria-hidden="true" />
              </ToggleIcon>
            </Toggle>
            <Toggle
              value="h3"
              title={props.mode === "latex" ? "Subsection" : "Heading 3"}
              aria-label={props.mode === "latex" ? "Subsection" : "Heading 3"}
            >
              <ToggleIcon>
                <Heading3 class="size-3.5" aria-hidden="true" />
              </ToggleIcon>
            </Toggle>
          </ToggleGroup>
          <ToolbarSeparator />
          <ToolbarGroup aria-label="Lists" disabled={!canWrite()}>
            <ToolbarButton
              title="Bulleted list"
              aria-label="Bulleted list"
              onClick={() => insertListBlock(false)}
            >
              <List class="size-3.5" aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton
              title="Numbered list"
              aria-label="Numbered list"
              onClick={() => insertListBlock(true)}
            >
              <ListOrdered class="size-3.5" aria-hidden="true" />
            </ToolbarButton>
          </ToolbarGroup>
          <Show when={props.onLocate && props.mode === "latex"}>
            <ToolbarSeparator />
            <ToolbarButton
              title="Show in PDF"
              aria-label="Show in PDF"
              onClick={() => {
                if (editor && binding) {
                  const pos = binding.cursorPosition(
                    editor.state.selection.head,
                  );
                  props.onLocate?.(pos.line);
                }
              }}
            >
              <FileOutput class="size-3.5" aria-hidden="true" />
              <span>Show in PDF</span>
            </ToolbarButton>
          </Show>
          {props.renderToolbarExtra?.(captureSelection, true)}
        </Toolbar>
      </DockPanelTools>
      <div
        class={richText.visualSource}
        ref={(element) => {
          host = element;
        }}
      />
    </div>
  );
}
