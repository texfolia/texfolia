import {
  AlignLeft,
  Bold,
  Code,
  FileOutput,
  FilePenLine,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  MessageSquarePlus,
  Pilcrow,
  Search,
} from "@lucide/solid";
import {
  createFormatForAria,
  createFormatForDisplay,
} from "@tanstack/solid-hotkeys";
import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/solid/toolbar";
import { For, type ParentProps, Show } from "solid-js";

import { type EditorActionId, editorShortcuts } from "~/lib/projects/shortcuts";

import type { EditorAction } from "./editor-actions";

export const editorActionGroups = [
  [
    { id: "find", label: "Find in file", icon: Search },
    { id: "format", label: "Format document", icon: AlignLeft },
    { id: "locate", label: "Show in PDF", icon: FileOutput },
    { id: "comment", label: "Add review comment", icon: MessageSquarePlus },
    { id: "suggest", label: "Propose text suggestion", icon: FilePenLine },
  ],
  [
    { id: "bold", label: "Bold", icon: Bold },
    { id: "italic", label: "Italic", icon: Italic },
    { id: "code", label: "Code", icon: Code },
  ],
  [
    { id: "paragraph", label: "Paragraph", icon: Pilcrow },
    { id: "section", label: "Section", icon: Heading2 },
    { id: "subsection", label: "Subsection", icon: Heading3 },
    { id: "bullets", label: "Bulleted list", icon: List },
    { id: "numbering", label: "Numbered list", icon: ListOrdered },
  ],
] as const;

export function EditorActionsToolbar(
  props: ParentProps<{
    action: (id: EditorActionId) => EditorAction | undefined;
    run: (id: EditorActionId) => void;
  }>,
) {
  const display = createFormatForDisplay();
  const aria = createFormatForAria();

  return (
    <Toolbar
      aria-label="Editor actions"
      class="w-full flex-nowrap gap-px overflow-x-auto rounded-none border-0 bg-transparent px-1.5 py-0.5"
    >
      <For each={editorActionGroups}>
        {(group, index) => (
          <>
            <Show when={index() > 0}>
              <ToolbarSeparator />
            </Show>
            <For each={group}>
              {(entry) => {
                const action = () => props.action(entry.id);
                const enabled = () =>
                  Boolean(action()) && action()?.enabled?.() !== false;
                return (
                  <ToolbarButton
                    aria-label={entry.label}
                    title={`${entry.label} (${display(editorShortcuts[entry.id])})`}
                    aria-pressed={
                      action()?.pressed
                        ? action()?.pressed?.()
                          ? "true"
                          : "false"
                        : undefined
                    }
                    disabled={!enabled()}
                    aria-keyshortcuts={
                      enabled() ? aria(editorShortcuts[entry.id]) : undefined
                    }
                    class="size-7 shrink-0 border-0 p-0 [&>svg]:size-3.5"
                    onClick={() => props.run(entry.id)}
                  >
                    <entry.icon aria-hidden="true" />
                  </ToolbarButton>
                );
              }}
            </For>
          </>
        )}
      </For>
      {props.children}
    </Toolbar>
  );
}
