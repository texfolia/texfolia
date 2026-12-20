<script lang="ts">
  import { Search } from "@lucide/svelte";
  import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandGroupLabel,
    CommandInput,
    CommandItem,
    CommandList,
  } from "@ui-sdk/svelte/command";
  import {
    Popover,
    PopoverContent,
    PopoverTrigger,
  } from "@ui-sdk/svelte/popover";

  import { toolPanelIds, toolPanels } from "#lib/projects/dock-layout.ts";
  import {
    type EditorActionId,
    editorShortcuts,
    projectShortcuts,
    toolShortcuts,
  } from "#lib/projects/shortcuts.ts";
  import {
    formatDisplayShortcut,
    type ProjectWorkspaceState,
  } from "#lib/projects/workspace-state.svelte.ts";

  let {
    workspace,
    onSave,
    onCompile,
  }: {
    workspace: ProjectWorkspaceState;
    onSave: () => void;
    onCompile: () => void;
  } = $props();

  const editorActionLabels: Record<EditorActionId, string> = {
    find: "Find in file",
    format: "Format document",
    locate: "Show in PDF",
    comment: "Add review comment",
    suggest: "Propose text suggestion",
    bold: "Bold",
    italic: "Italic",
    code: "Code",
    paragraph: "Paragraph",
    section: "Section",
    subsection: "Subsection",
    bullets: "Bulleted list",
    numbering: "Numbered list",
  };

  const activeEditorActions = $derived(
    (Object.keys(editorActionLabels) as EditorActionId[]).filter((id) =>
      Boolean(workspace.editorActions?.[id]),
    ),
  );

  const files = $derived(workspace.nodes.filter((n) => n.kind !== "folder"));

  function closeAnd(fn: () => void) {
    workspace.commandPaletteOpen = false;
    fn();
  }
</script>

<Popover
  open={workspace.commandPaletteOpen}
  onOpenChange={(open) => {
    workspace.commandPaletteOpen = open;
  }}
>
  <PopoverTrigger
    aria-label="Command palette"
    aria-keyshortcuts={projectShortcuts.palette}
    title="Command palette ({formatDisplayShortcut(projectShortcuts.palette)})"
    class="border-border bg-muted/50 text-muted-foreground flex h-7 w-full items-center gap-2 rounded-md border px-2 text-start text-xs shadow-inner"
  >
    <Search class="size-3.5 shrink-0" aria-hidden="true" />
    <span class="flex-1 truncate">Search commands and files</span>
    <kbd
      class="bg-muted text-muted-foreground hidden rounded px-1 py-0.5 text-[10px] sm:inline"
    >
      {formatDisplayShortcut(projectShortcuts.palette)}
    </kbd>
  </PopoverTrigger>

  <PopoverContent
    aria-label="Command palette"
    align="center"
    side="bottom"
    sideOffset={-28}
    class="w-(--anchor-width) max-w-none overflow-visible rounded-md border-0 bg-transparent p-0 shadow-none"
  >
    <Command
      class="border-border bg-popover flex flex-col rounded-md border shadow-lg"
    >
      <div class="border-border flex items-center border-b px-2.5">
        <Search
          class="text-muted-foreground size-3.5 shrink-0"
          aria-hidden="true"
        />
        <CommandInput
          aria-label="Search commands and files"
          placeholder="Search commands and files…"
          class="text-foreground placeholder:text-muted-foreground h-8 w-full border-0 bg-transparent px-2 text-xs outline-none"
        />
      </div>

      <CommandList class="max-h-[min(28rem,60vh)] overflow-y-auto p-1.5">
        <CommandEmpty class="text-muted-foreground py-6 text-center text-xs">
          No matching commands or files.
        </CommandEmpty>

        <CommandGroup>
          <CommandGroupLabel
            class="text-muted-foreground px-2 py-1 text-[11px] font-medium"
          >
            Actions
          </CommandGroupLabel>
          <CommandItem
            value="action:save"
            class="flex items-center justify-between rounded px-2 py-1.5 text-xs"
            onSelect={() => closeAnd(onSave)}
          >
            <span>Save</span>
            <kbd class="text-muted-foreground text-[10px]">
              {formatDisplayShortcut(projectShortcuts.save)}
            </kbd>
          </CommandItem>
          <CommandItem
            value="action:compile"
            class="flex items-center justify-between rounded px-2 py-1.5 text-xs"
            onSelect={() => closeAnd(onCompile)}
          >
            <span>Compile</span>
            <kbd class="text-muted-foreground text-[10px]">
              {formatDisplayShortcut(projectShortcuts.compile)}
            </kbd>
          </CommandItem>
          <CommandItem
            value="action:search-project"
            class="flex items-center justify-between rounded px-2 py-1.5 text-xs"
            onSelect={() => closeAnd(() => workspace.openToolPanel("search"))}
          >
            <span>Search in project</span>
            <kbd class="text-muted-foreground text-[10px]">
              {formatDisplayShortcut(toolShortcuts.search)}
            </kbd>
          </CommandItem>
        </CommandGroup>

        {#if activeEditorActions.length > 0}
          <CommandGroup>
            <CommandGroupLabel
              class="text-muted-foreground px-2 py-1 text-[11px] font-medium"
            >
              Editor
            </CommandGroupLabel>
            {#each activeEditorActions as actionId (actionId)}
              <CommandItem
                value="editor:{actionId}"
                class="flex items-center justify-between rounded px-2 py-1.5 text-xs"
                onSelect={() =>
                  closeAnd(() => workspace.editorActions?.[actionId]?.run())}
              >
                <span>{editorActionLabels[actionId]}</span>
                <kbd class="text-muted-foreground text-[10px]">
                  {formatDisplayShortcut(editorShortcuts[actionId])}
                </kbd>
              </CommandItem>
            {/each}
          </CommandGroup>
        {/if}

        <CommandGroup>
          <CommandGroupLabel
            class="text-muted-foreground px-2 py-1 text-[11px] font-medium"
          >
            Panels
          </CommandGroupLabel>
          {#each toolPanelIds.filter((id) => id !== "search" && id !== "settings") as panelId (panelId)}
            {const verb = $derived(
              panelId === "chats" || panelId === "agent" ? "Toggle" : "Show",
            )}
            <CommandItem
              value="panel:{panelId}"
              class="flex items-center justify-between rounded px-2 py-1.5 text-xs"
              onSelect={() =>
                closeAnd(() =>
                  verb === "Toggle"
                    ? workspace.toggleToolPanel(panelId)
                    : workspace.openToolPanel(panelId),
                )}
            >
              <span>{verb} {toolPanels[panelId].title} panel</span>
              <kbd class="text-muted-foreground text-[10px]">
                {formatDisplayShortcut(toolShortcuts[panelId])}
              </kbd>
            </CommandItem>
          {/each}
          <CommandItem
            value="dialog:settings"
            class="flex items-center justify-between rounded px-2 py-1.5 text-xs"
            onSelect={() =>
              closeAnd(() => {
                workspace.settingsDialogOpen = true;
              })}
          >
            <span>Open Settings</span>
            <kbd class="text-muted-foreground text-[10px]">
              {formatDisplayShortcut(toolShortcuts.settings)}
            </kbd>
          </CommandItem>
          <CommandItem
            value="panel:bottom"
            class="flex items-center justify-between rounded px-2 py-1.5 text-xs"
            onSelect={() => closeAnd(() => workspace.toggleBottomPanel())}
          >
            <span>Toggle bottom panel</span>
            <kbd class="text-muted-foreground text-[10px]">
              {formatDisplayShortcut(projectShortcuts.bottom)}
            </kbd>
          </CommandItem>
          <CommandItem
            value="panel:problems"
            class="flex items-center justify-between rounded px-2 py-1.5 text-xs"
            onSelect={() =>
              closeAnd(() => workspace.toggleBottomPanel("problems"))}
          >
            <span>Toggle Problems</span>
            <kbd class="text-muted-foreground text-[10px]">
              {formatDisplayShortcut(projectShortcuts.problems)}
            </kbd>
          </CommandItem>
          <CommandItem
            value="panel:output"
            class="flex items-center justify-between rounded px-2 py-1.5 text-xs"
            onSelect={() =>
              closeAnd(() => workspace.toggleBottomPanel("output"))}
          >
            <span>Show Output</span>
          </CommandItem>
        </CommandGroup>

        {#if files.length > 0}
          <CommandGroup>
            <CommandGroupLabel
              class="text-muted-foreground px-2 py-1 text-[11px] font-medium"
            >
              Files
            </CommandGroupLabel>
            {#each files as file (file.id)}
              <CommandItem
                value="file:{file.id}:{file.path}"
                class="flex items-center justify-between rounded px-2 py-1.5 text-xs"
                onSelect={() =>
                  closeAnd(() => workspace.openFile(file.id, true))}
              >
                <span class="truncate">{file.path}</span>
              </CommandItem>
            {/each}
          </CommandGroup>
        {/if}
      </CommandList>
    </Command>
  </PopoverContent>
</Popover>
