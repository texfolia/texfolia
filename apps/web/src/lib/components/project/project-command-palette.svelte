<script lang="ts">
  import { Search } from "@lucide/svelte";

  import * as Command from "#lib/components/ui/command/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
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

  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
    onSave: () => void;
    onCompile: () => void;
  }

  let { workspace, onSave, onCompile }: Props = $props();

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

<Popover.Root
  open={workspace.commandPaletteOpen}
  onOpenChange={(open) => {
    workspace.commandPaletteOpen = open;
  }}
>
  <Popover.Trigger
    aria-label="Command palette"
    aria-keyshortcuts={projectShortcuts.palette}
    title="Command palette ({formatDisplayShortcut(projectShortcuts.palette)})"
    class={styles.paletteTrigger}
  >
    <Search aria-hidden="true" />
    <span class={styles.truncate}>Search commands and files</span>
    <Kbd>{formatDisplayShortcut(projectShortcuts.palette)}</Kbd>
  </Popover.Trigger>

  <Popover.Content
    aria-label="Command palette"
    align="center"
    side="bottom"
    sideOffset={4}
    class={styles.palettePopover}
  >
    <Command.Root>
      <Command.Input
        aria-label="Search commands and files"
        placeholder="Search commands and files…"
      />

      <Command.List>
        <Command.Empty>No matching commands or files.</Command.Empty>

        <Command.Group>
          <Command.GroupLabel>Actions</Command.GroupLabel>
          <Command.Item value="action:save" onSelect={() => closeAnd(onSave)}>
            <span>Save</span>
            <Command.Shortcut>
              {formatDisplayShortcut(projectShortcuts.save)}
            </Command.Shortcut>
          </Command.Item>
          <Command.Item
            value="action:compile"
            onSelect={() => closeAnd(onCompile)}
          >
            <span>Compile</span>
            <Command.Shortcut>
              {formatDisplayShortcut(projectShortcuts.compile)}
            </Command.Shortcut>
          </Command.Item>
          <Command.Item
            value="action:search-project"
            onSelect={() => closeAnd(() => workspace.openToolPanel("search"))}
          >
            <span>Search in project</span>
            <Command.Shortcut>
              {formatDisplayShortcut(toolShortcuts.search)}
            </Command.Shortcut>
          </Command.Item>
        </Command.Group>

        {#if activeEditorActions.length > 0}
          <Command.Group>
            <Command.GroupLabel>Editor</Command.GroupLabel>
            {#each activeEditorActions as actionId (actionId)}
              <Command.Item
                value="editor:{actionId}"
                onSelect={() =>
                  closeAnd(() => workspace.editorActions?.[actionId]?.run())}
              >
                <span>{editorActionLabels[actionId]}</span>
                <Command.Shortcut>
                  {formatDisplayShortcut(editorShortcuts[actionId])}
                </Command.Shortcut>
              </Command.Item>
            {/each}
          </Command.Group>
        {/if}

        <Command.Group>
          <Command.GroupLabel>Panels</Command.GroupLabel>
          {#each toolPanelIds.filter((id) => id !== "search" && id !== "settings") as panelId (panelId)}
            {const verb = $derived(
              panelId === "chats" || panelId === "agent" ? "Toggle" : "Show",
            )}
            <Command.Item
              value="panel:{panelId}"
              onSelect={() =>
                closeAnd(() =>
                  verb === "Toggle"
                    ? workspace.toggleToolPanel(panelId)
                    : workspace.openToolPanel(panelId),
                )}
            >
              <span>{verb} {toolPanels[panelId].title} panel</span>
              <Command.Shortcut>
                {formatDisplayShortcut(toolShortcuts[panelId])}
              </Command.Shortcut>
            </Command.Item>
          {/each}
          <Command.Item
            value="dialog:settings"
            onSelect={() =>
              closeAnd(() => {
                workspace.settingsDialogOpen = true;
              })}
          >
            <span>Open Settings</span>
            <Command.Shortcut>
              {formatDisplayShortcut(toolShortcuts.settings)}
            </Command.Shortcut>
          </Command.Item>
          <Command.Item
            value="panel:bottom"
            onSelect={() => closeAnd(() => workspace.toggleBottomPanel())}
          >
            <span>Toggle bottom panel</span>
            <Command.Shortcut>
              {formatDisplayShortcut(projectShortcuts.bottom)}
            </Command.Shortcut>
          </Command.Item>
          <Command.Item
            value="panel:problems"
            onSelect={() =>
              closeAnd(() => workspace.toggleBottomPanel("problems"))}
          >
            <span>Toggle Problems</span>
            <Command.Shortcut>
              {formatDisplayShortcut(projectShortcuts.problems)}
            </Command.Shortcut>
          </Command.Item>
          <Command.Item
            value="panel:output"
            onSelect={() =>
              closeAnd(() => workspace.toggleBottomPanel("output"))}
          >
            <span>Show Output</span>
          </Command.Item>
        </Command.Group>

        {#if files.length > 0}
          <Command.Group>
            <Command.GroupLabel>Files</Command.GroupLabel>
            {#each files as file (file.id)}
              <Command.Item
                value="file:{file.id}:{file.path}"
                onSelect={() =>
                  closeAnd(() => workspace.openFile(file.id, true))}
              >
                <span class={styles.truncate}>{file.path}</span>
              </Command.Item>
            {/each}
          </Command.Group>
        {/if}
      </Command.List>
    </Command.Root>
  </Popover.Content>
</Popover.Root>
