import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "#components/ui/dropdown-menu.tsx";
import {
  useShortcuts,
  type WorkspaceCommandId,
  type WorkspaceCommands,
} from "#lib/projects/commands.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

export type CommandItem =
  | "separator"
  | {
      label: string;
      command: WorkspaceCommandId;
      /** Replaces what the command does, for a menu that knows more. */
      onSelect?: () => void;
    }
  | { label: string; onSelect: () => void }
  | { label: string; items: CommandItem[] };

/** The items of a menu, with the state and the keys of their commands. */
export function CommandItems({
  items,
  commands,
}: {
  items: CommandItem[];
  commands: WorkspaceCommands;
}) {
  const workspace = useWorkspace();
  const shortcut = useShortcuts();
  // What the editor offers changes with the file and its mode.
  useWorkspaceState(() => workspace.editorActions);

  return items.map((entry, index) => {
    if (entry === "separator") return <DropdownMenuSeparator key={index} />;
    const { label } = entry;
    if ("items" in entry)
      return (
        <DropdownMenuSub key={label}>
          <DropdownMenuSubTrigger>{label}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="min-w-44">
            <CommandItems items={entry.items} commands={commands} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      );
    if (!("command" in entry))
      return (
        <DropdownMenuItem
          key={`${index} ${label}`}
          value={`${index} ${label}`}
          onSelect={entry.onSelect}
        >
          <span className="max-w-64 truncate">{label}</span>
        </DropdownMenuItem>
      );
    const { command: id, onSelect = () => void commands.run(id) } = entry;
    const command = commands.list.find((known) => known.id === id);
    const keys = shortcut(id);
    return (
      <DropdownMenuItem
        key={id}
        value={id}
        disabled={command?.enabled?.() === false}
        onSelect={onSelect}
      >
        {label}
        {keys && <DropdownMenuShortcut>{keys}</DropdownMenuShortcut>}
      </DropdownMenuItem>
    );
  });
}
