import { Search } from "lucide-react";

import * as Command from "#lib/components/ui/command.tsx";
import { Kbd } from "#lib/components/ui/kbd.tsx";
import * as Popover from "#lib/components/ui/popover.tsx";
import {
  useShortcuts,
  type WorkspaceCommands,
} from "#lib/projects/commands.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import styles from "./project-panels.module.css";

const groups = [
  { id: "file", label: "Actions" },
  { id: "editor", label: "Editor" },
  { id: "view", label: "Panels" },
] as const;

export function ProjectCommandPalette({
  commands,
}: {
  commands: WorkspaceCommands;
}) {
  const workspace = useWorkspace();
  const open = useWorkspaceState((state) => state.commandPaletteOpen);
  const shortcut = useShortcuts()("palette.open");

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => workspace.update({ commandPaletteOpen: next })}
    >
      <Popover.Trigger
        aria-label="Command palette"
        title={`Command palette (${shortcut})`}
        className={styles.paletteTrigger}
      >
        <Search aria-hidden="true" />
        <span className={styles.truncate}>Search commands and files</span>
        <Kbd>{shortcut}</Kbd>
      </Popover.Trigger>
      <Popover.Content
        aria-label="Command palette"
        align="center"
        side="bottom"
        sideOffset={4}
        className="z-60 w-(--anchor-width) max-w-[min(32rem,calc(100vw-1.5rem))] overflow-hidden p-0 shadow-lg transition-none"
      >
        <Palette commands={commands} />
      </Popover.Content>
    </Popover.Root>
  );
}

function Palette({ commands }: { commands: WorkspaceCommands }) {
  const workspace = useWorkspace();
  const nodes = useProject((project) => project.nodes);
  const shortcut = useShortcuts();
  const files = nodes.filter(({ kind }) => kind !== "folder");

  function select(run: () => void) {
    workspace.update({ commandPaletteOpen: false });
    run();
  }

  return (
    <Command.Root>
      <Command.Input
        aria-label="Search commands and files"
        placeholder="Search commands and files…"
      />
      <Command.Empty>No matching commands or files.</Command.Empty>
      <Command.List>
        {groups.map(({ id, label }) => {
          const available = commands.list.filter(
            ({ group, inPalette = true, enabled }) =>
              group === id && inPalette && (!enabled || enabled()),
          );
          if (available.length === 0) return null;
          return (
            <Command.Group key={id}>
              <Command.GroupLabel>{label}</Command.GroupLabel>
              {available.map((command) => (
                <Command.Item
                  key={command.id}
                  value={command.id}
                  onSelect={() => select(command.run)}
                >
                  <span>{command.label}</span>
                  {command.hotkey && (
                    <Command.Shortcut>{shortcut(command.id)}</Command.Shortcut>
                  )}
                </Command.Item>
              ))}
            </Command.Group>
          );
        })}
        {files.length > 0 && (
          <Command.Group>
            <Command.GroupLabel>Files</Command.GroupLabel>
            {files.map(({ id, path }) => (
              <Command.Item
                key={id}
                value={`file:${id}:${path}`}
                onSelect={() => select(() => workspace.openFile(id, true))}
              >
                <span className={styles.truncate}>{path}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
      </Command.List>
    </Command.Root>
  );
}
