import { Bold, Code, Italic } from "@lucide/solid";
import { Editor, Extension, getSchema } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import { Toggle, ToggleIcon } from "@ui-sdk/solid/toggle";
import { Toolbar } from "@ui-sdk/solid/toolbar";
import { createEffect, createSignal, For, onSettled } from "solid-js";

import { markdownFormat } from "~/lib/editor/rich-text/formats";
import { markdownExtensions } from "~/lib/editor/rich-text/markdown/schema";

type Mark = "bold" | "italic" | "code";

const markTools = [
  { mark: "bold", label: "Bold", icon: Bold },
  { mark: "italic", label: "Italic", icon: Italic },
  { mark: "code", label: "Inline code", icon: Code },
] as const satisfies readonly {
  mark: Mark;
  label: string;
  icon: typeof Bold;
}[];

export default function CommentEditor(props: {
  value: string;
  placeholder: string;
  ariaLabel: string;
  disabled?: boolean;
  compact?: boolean;
  onInput: (markdown: string) => void;
  onSubmit?: () => void;
}) {
  let host: HTMLDivElement | undefined;
  let editor: Editor | undefined;
  let lastSerialized = props.value;
  const [marks, setMarks] = createSignal<ReadonlySet<Mark>>(new Set());

  function updateMarks() {
    const active = new Set<Mark>();
    for (const { mark } of markTools) {
      if (editor?.isActive(mark)) active.add(mark);
    }
    setMarks(active);
  }

  createEffect(
    () => props.disabled ?? false,
    (disabled) => {
      if (editor && !editor.isDestroyed && editor.isEditable === disabled) {
        editor.setEditable(!disabled);
      }
    },
  );

  createEffect(
    () => props.value,
    (next) => {
      if (!editor || editor.isDestroyed || next === lastSerialized) return;
      lastSerialized = next;
      const doc = markdownFormat.parse(next, editor.schema);
      editor.commands.setContent(doc.toJSON(), { emitUpdate: false });
    },
  );

  onSettled(() => {
    const element = host;
    if (!element) return;

    const SubmitShortcut = Extension.create({
      name: "commentSubmitShortcut",
      addKeyboardShortcuts() {
        return {
          "Mod-Enter": () => {
            props.onSubmit?.();
            return true;
          },
        };
      },
    });

    const extensions = [
      ...markdownExtensions,
      Placeholder.configure({ placeholder: props.placeholder }),
      SubmitShortcut,
    ];

    editor = new Editor({
      element,
      extensions,
      content: markdownFormat
        .parse(props.value, getSchema(extensions))
        .toJSON(),
      editable: !(props.disabled ?? false),
      editorProps: {
        attributes: {
          "aria-label": props.ariaLabel,
          "aria-multiline": "true",
          role: "textbox",
          class: props.compact
            ? "min-h-7 px-2 py-1 text-xs focus:outline-none"
            : "min-h-14 px-2 py-1.5 text-xs focus:outline-none",
        },
      },
      onUpdate({ editor: current }) {
        const serialized = markdownFormat.serialize(current.state.doc).trim();
        lastSerialized = serialized;
        props.onInput(serialized);
        updateMarks();
      },
      onSelectionUpdate() {
        updateMarks();
      },
    });

    return () => {
      editor?.destroy();
      editor = undefined;
    };
  });

  function toggle(mark: Mark) {
    editor?.chain().focus().toggleMark(mark).run();
    updateMarks();
  }

  return (
    <div class="border-border bg-chrome-panel focus-within:border-ring focus-within:ring-ring/50 flex flex-col rounded-lg border focus-within:ring-[3px]">
      <Toolbar
        class="border-border/60 flex h-[1.9375rem] items-center gap-0.5 border-b px-1 py-0.5"
        aria-label="Comment formatting"
        disabled={props.disabled}
      >
        <For each={markTools}>
          {(tool) => {
            const Icon = tool.icon;
            return (
              <Toggle
                aria-label={tool.label}
                title={tool.label}
                pressed={marks().has(tool.mark)}
                onPressedChange={() => toggle(tool.mark)}
                class="text-muted-foreground hover:bg-hover hover:text-foreground data-pressed:bg-pressed data-pressed:text-foreground rounded p-1 data-disabled:opacity-50"
              >
                <ToggleIcon>
                  <Icon class="size-3" aria-hidden="true" />
                </ToggleIcon>
              </Toggle>
            );
          }}
        </For>
      </Toolbar>
      <div
        class="min-w-0"
        ref={(element) => {
          host = element;
        }}
      />
    </div>
  );
}
