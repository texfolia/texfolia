import { Search01Icon } from "@hugeicons/core-free-icons";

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
import { Icon } from "#components/ui/icon.tsx";
import { Kbd } from "#components/ui/kbd.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#components/ui/popover.tsx";
import { FileIcon } from "#components/ui/tree.tsx";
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
  { id: "view", label: "View" },
] as const;

export function ProjectCommandPalette({
  commands,
}: {
  commands: WorkspaceCommands;
}) {
  const workspace = useWorkspace();
  const palette = useWorkspaceState((state) => state.palette);
  const projectName = useProject((project) => project.projectName);
  const shortcut = useShortcuts()("palette.open");

  return (
    <Popover
      open={palette !== null}
      onOpenChange={(open) =>
        workspace.update({ palette: open ? "all" : null })
      }
    >
      <PopoverTrigger
        aria-label="Command palette"
        title={`Command palette (${shortcut})`}
        render={<Button variant="outline" size="sm" />}
        className="text-muted-foreground sm:bg-background max-sm:w-8 max-sm:border-transparent max-sm:bg-transparent max-sm:px-0 max-sm:shadow-none sm:w-full sm:ps-2 sm:pe-1"
      >
        <Icon icon={Search01Icon} />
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
        sideOffset={-28}
        className="w-[min(36rem,calc(100vw-1.5rem))] p-0"
      >
        <Palette
          key={palette}
          commands={commands}
          filesOnly={palette === "files"}
        />
      </PopoverContent>
    </Popover>
  );
}

function Palette({
  commands,
  filesOnly,
}: {
  commands: WorkspaceCommands;
  filesOnly: boolean;
}) {
  const workspace = useWorkspace();
  const nodes = useProject((project) => project.nodes);
  const shortcut = useShortcuts();
  const files = nodes.filter(({ kind }) => kind !== "folder");

  function select(run: () => void) {
    workspace.update({ palette: null });
    run();
  }

  return (
    <Command>
      <CommandInput
        aria-label={filesOnly ? "Search files" : "Search commands and files"}
        placeholder={filesOnly ? "Open file" : "Search"}
      />
      <CommandEmpty>No results</CommandEmpty>
      <CommandList>
        {(filesOnly ? [] : groups).map(({ id, label }) => {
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
                <FileIcon name={path} />
                <span className="min-w-0 flex-1 truncate">{path}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}
