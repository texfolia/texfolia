<script lang="ts">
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
  } from "@lucide/svelte";
  import {
    Toolbar,
    ToolbarButton,
    ToolbarSeparator,
  } from "@ui-sdk/svelte/toolbar";
  import type { Snippet } from "svelte";

  import {
    type EditorActionId,
    editorShortcuts,
  } from "#lib/projects/shortcuts.ts";
  import { formatDisplayShortcut } from "#lib/projects/workspace-state.svelte.ts";

  import type { EditorActions } from "./editor-actions.ts";

  let {
    actions = null,
    trailing,
  }: {
    actions?: EditorActions | null;
    trailing?: Snippet;
  } = $props();

  type ActionDef = {
    id: EditorActionId;
    label: string;
    Icon: typeof Search;
  };

  const groups: ActionDef[][] = [
    [
      { id: "find", label: "Find in file", Icon: Search },
      { id: "format", label: "Format document", Icon: AlignLeft },
      { id: "locate", label: "Show in PDF", Icon: FileOutput },
      { id: "comment", label: "Add review comment", Icon: MessageSquarePlus },
      { id: "suggest", label: "Propose text suggestion", Icon: FilePenLine },
    ],
    [
      { id: "bold", label: "Bold", Icon: Bold },
      { id: "italic", label: "Italic", Icon: Italic },
      { id: "code", label: "Code", Icon: Code },
    ],
    [
      { id: "paragraph", label: "Paragraph", Icon: Pilcrow },
      { id: "section", label: "Section", Icon: Heading2 },
      { id: "subsection", label: "Subsection", Icon: Heading3 },
      { id: "bullets", label: "Bulleted list", Icon: List },
      { id: "numbering", label: "Numbered list", Icon: ListOrdered },
    ],
  ];

  function getAction(id: EditorActionId) {
    return actions?.[id];
  }

  function isEnabled(id: EditorActionId): boolean {
    const entry = getAction(id);
    if (!entry) return false;
    return entry.enabled ? entry.enabled() : true;
  }

  function isPressed(id: EditorActionId): boolean | undefined {
    const entry = getAction(id);
    if (!entry?.pressed) return undefined;
    return entry.pressed();
  }
</script>

<Toolbar
  aria-label="Editor actions"
  class="w-full flex-nowrap gap-px overflow-x-auto rounded-none border-0 bg-transparent px-1.5 py-0.5"
>
  {#each groups as group, gi (gi)}
    {#if gi > 0}
      <ToolbarSeparator />
    {/if}
    {#each group as item (item.id)}
      {const shortcut = $derived(editorShortcuts[item.id])}
      {const enabled = $derived(isEnabled(item.id))}
      {const pressed = $derived(isPressed(item.id))}
      <ToolbarButton
        aria-label={item.label}
        title="{item.label} ({formatDisplayShortcut(shortcut)})"
        aria-pressed={pressed}
        aria-keyshortcuts={enabled ? shortcut : undefined}
        disabled={!enabled}
        class="size-7 shrink-0 border-0 p-0 [&>svg]:size-3.5"
        onclick={() => getAction(item.id)?.run()}
      >
        <item.Icon aria-hidden="true" />
      </ToolbarButton>
    {/each}
  {/each}

  {#if trailing}
    {@render trailing()}
  {/if}
</Toolbar>
