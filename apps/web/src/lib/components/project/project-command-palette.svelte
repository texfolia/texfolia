<script lang="ts">
  import { Search } from "@lucide/svelte";

  import * as Command from "#lib/components/ui/command/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import {
    formatCommandShortcut,
    type WorkspaceCommand,
    type WorkspaceCommandRegistry,
  } from "#lib/projects/commands.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
    commands: WorkspaceCommandRegistry;
  }

  let { workspace, commands }: Props = $props();

  const paletteShortcut = $derived(commands.shortcut("palette.open"));
  const paletteAria = $derived(commands.hotkey("palette.open"));

  const fileCommands = $derived(
    commands.list.filter(
      (c) =>
        c.inPalette !== false &&
        c.group === "file" &&
        (!c.enabled || c.enabled()),
    ),
  );
  const editorCommands = $derived(
    commands.list.filter(
      (c) =>
        c.inPalette !== false &&
        c.group === "editor" &&
        (!c.enabled || c.enabled()),
    ),
  );
  const viewCommands = $derived(
    commands.list.filter(
      (c) =>
        c.inPalette !== false &&
        c.group === "view" &&
        (!c.enabled || c.enabled()),
    ),
  );

  const files = $derived(workspace.nodes.filter((n) => n.kind !== "folder"));

  function runCommand(cmd: WorkspaceCommand) {
    workspace.commandPaletteOpen = false;
    cmd.run();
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
    aria-keyshortcuts={typeof paletteAria === "string"
      ? paletteAria
      : undefined}
    title="Command palette ({paletteShortcut})"
    class={styles.paletteTrigger}
  >
    <Search aria-hidden="true" />
    <span class={styles.truncate}>Search commands and files</span>
    <Kbd>{paletteShortcut}</Kbd>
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

        {#if fileCommands.length > 0}
          <Command.Group>
            <Command.GroupLabel>Actions</Command.GroupLabel>
            {#each fileCommands as cmd (cmd.id)}
              <Command.Item value={cmd.id} onSelect={() => runCommand(cmd)}>
                <span>{cmd.label}</span>
                {#if cmd.hotkey}
                  <Command.Shortcut>
                    {formatCommandShortcut(cmd.hotkey)}
                  </Command.Shortcut>
                {/if}
              </Command.Item>
            {/each}
          </Command.Group>
        {/if}

        {#if editorCommands.length > 0}
          <Command.Group>
            <Command.GroupLabel>Editor</Command.GroupLabel>
            {#each editorCommands as cmd (cmd.id)}
              <Command.Item value={cmd.id} onSelect={() => runCommand(cmd)}>
                <span>{cmd.label}</span>
                {#if cmd.hotkey}
                  <Command.Shortcut>
                    {formatCommandShortcut(cmd.hotkey)}
                  </Command.Shortcut>
                {/if}
              </Command.Item>
            {/each}
          </Command.Group>
        {/if}

        {#if viewCommands.length > 0}
          <Command.Group>
            <Command.GroupLabel>Panels</Command.GroupLabel>
            {#each viewCommands as cmd (cmd.id)}
              <Command.Item value={cmd.id} onSelect={() => runCommand(cmd)}>
                <span>{cmd.label}</span>
                {#if cmd.hotkey}
                  <Command.Shortcut>
                    {formatCommandShortcut(cmd.hotkey)}
                  </Command.Shortcut>
                {/if}
              </Command.Item>
            {/each}
          </Command.Group>
        {/if}

        {#if files.length > 0}
          <Command.Group>
            <Command.GroupLabel>Files</Command.GroupLabel>
            {#each files as file (file.id)}
              <Command.Item
                value="file:{file.id}:{file.path}"
                onSelect={() => {
                  workspace.commandPaletteOpen = false;
                  workspace.openFile(file.id, true);
                }}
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
