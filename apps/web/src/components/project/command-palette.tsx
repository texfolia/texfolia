import { Search } from "lucide-react";

import { Button } from "#components/ui/button.tsx";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "#components/ui/command.tsx";
import {} from "#components/ui/command.tsx";
import { Kbd } from "#components/ui/kbd.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#components/ui/popover.tsx";
import {
  useShortcuts,
  type WorkspaceCommands,
} from "#lib/projects/commands.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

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
  const projectName = useProject((project) => project.projectName);
  const shortcut = useShortcuts()("palette.open");

  return (
    <Popover
      open={open}
      onOpenChange={(next) => workspace.update({ commandPaletteOpen: next })}
    >
      <PopoverTrigger
        aria-label="Command palette"
        title={`Command palette (${shortcut})`}
        render={<Button variant="outline" size="sm" />}
        className="text-muted-foreground sm:bg-background w-6 px-0 max-sm:border-transparent max-sm:bg-transparent sm:w-full sm:ps-2 sm:pe-0.5"
      >
        <Search aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-start max-sm:hidden">
          {projectName}
        </span>
        <Kbd className="max-sm:hidden">{shortcut}</Kbd>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Command palette"
        align="center"
        side="bottom"
        // As tall as the trigger, so that the palette opens over it.
        sideOffset={-24}
        className="w-[min(36rem,calc(100vw-1.5rem))] p-0"
      >
        <Palette commands={commands} />
      </PopoverContent>
    </Popover>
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
    <Command>
      <CommandInput
        aria-label="Search commands and files"
        placeholder="Search"
      />
      <CommandEmpty>No results</CommandEmpty>
      <CommandList>
        {groups.map(({ id, label }) => {
          const available = commands.list.filter(
            ({ group, inPalette = true, enabled }) =>
              group === id && inPalette && (!enabled || enabled()),
          );
          if (available.length === 0) return null;
          return (
            <CommandGroup key={id} heading={label}>
              {available.map((command) => (
                <CommandItem
                  key={command.id}
                  value={command.id}
                  onSelect={() => select(command.run)}
                >
                  <span>{command.label}</span>
                  {command.hotkey && (
                    <CommandShortcut>{shortcut(command.id)}</CommandShortcut>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          );
        })}
        {files.length > 0 && (
          <CommandGroup heading="Files">
            {files.map(({ id, path }) => (
              <CommandItem
                key={id}
                value={`file:${id}:${path}`}
                onSelect={() => select(() => workspace.openFile(id, true))}
              >
                <span className="min-w-0 flex-1 truncate">{path}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}
