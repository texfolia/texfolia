import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { MenuIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "#components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu.tsx";
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from "#components/ui/menubar.tsx";
import {
  useShortcuts,
  type WorkspaceCommandId,
  type WorkspaceCommands,
} from "#lib/projects/commands.ts";
import { navigationQuery } from "#lib/projects/projects.functions.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

type Item =
  | "separator"
  | { label: string; command: WorkspaceCommandId }
  | { label: string; onSelect: () => void; disabled?: boolean }
  | { label: string; items: Item[] };

const item = (label: string, command: WorkspaceCommandId): Item => ({
  label,
  command,
});

const editMenu: Item[] = [
  item("Undo", "editor.undo"),
  item("Redo", "editor.redo"),
  "separator",
  item("Find", "editor.find"),
  item("Find in project", "panel.search"),
  "separator",
  item("Ask agent about selection", "editor.ask"),
];

const viewMenu: Item[] = [
  item("Command palette", "palette.open"),
  "separator",
  {
    label: "Panels",
    items: [
      item("Files", "panel.project"),
      item("Search", "panel.search"),
      item("Outline", "panel.outline"),
      item("Symbols", "panel.symbols"),
      item("Git", "panel.git"),
      item("Review", "panel.review"),
      item("Agent", "panel.agent"),
      item("Chats", "panel.chats"),
    ],
  },
  item("Problems", "panel.problems"),
  item("Output", "panel.output"),
  item("Toggle bottom panel", "view.toggleBottom"),
  "separator",
  item("Show in PDF", "editor.locate"),
];

const insertMenu: Item[] = [
  item("Figure", "editor.figure"),
  item("Table", "editor.table"),
  item("Citation", "editor.cite"),
  "separator",
  item("Comment", "editor.comment"),
  item("Suggestion", "editor.suggest"),
];

const formatMenu: Item[] = [
  {
    label: "Text",
    items: [
      item("Bold", "editor.bold"),
      item("Italic", "editor.italic"),
      item("Code", "editor.code"),
    ],
  },
  {
    label: "Headings",
    items: [
      item("Section", "editor.section"),
      item("Subsection", "editor.subsection"),
      item("Paragraph", "editor.paragraph"),
    ],
  },
  {
    label: "Lists",
    items: [
      item("Bulleted list", "editor.bullets"),
      item("Numbered list", "editor.numbering"),
    ],
  },
  "separator",
  item("Format document", "editor.format"),
];

const helpMenu: Item[] = [
  {
    label: "Documentation",
    onSelect: () => window.open("https://docs.texfolia.com/", "_blank"),
  },
];

/** File, Edit, View and the rest. Phones get them behind one button. */
export function MenuBar({ commands }: { commands: WorkspaceCommands }) {
  const [opened, setOpened] = useState(false);
  const menus = [
    { label: "File", items: useFileMenu(opened) },
    { label: "Edit", items: editMenu },
    { label: "View", items: viewMenu },
    { label: "Insert", items: insertMenu },
    { label: "Format", items: formatMenu },
    { label: "Help", items: helpMenu },
  ];
  return (
    <>
      <Menubar
        aria-label="Menu bar"
        className="h-auto border-0 p-0 max-md:hidden"
      >
        {menus.map(({ label, items }) => (
          <MenubarMenu key={label} onOpenChange={() => setOpened(true)}>
            <MenubarTrigger>{label}</MenubarTrigger>
            <MenubarContent className="w-auto min-w-48" sideOffset={4}>
              <Items items={items} commands={commands} />
            </MenubarContent>
          </MenubarMenu>
        ))}
      </Menubar>
      <DropdownMenu onOpenChange={() => setOpened(true)}>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="md:hidden"
              aria-label="Menu"
            />
          }
        >
          <MenuIcon aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto min-w-40">
          <Items items={menus} commands={commands} />
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

function useFileMenu(opened: boolean): Item[] {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const canWrite = useProject((project) => project.canWrite);
  const { data } = useQuery({ ...navigationQuery, enabled: opened });
  const recent = (data?.recentProjects ?? []).filter(
    ({ id }) => id !== workspace.projectId,
  );
  const create = (kind: "text" | "folder") => () =>
    workspace.update({ createEntryRequest: { kind } });
  return [
    { label: "New file…", onSelect: create("text"), disabled: !canWrite },
    { label: "New folder…", onSelect: create("folder"), disabled: !canWrite },
    {
      label: "Open recent",
      items: [
        ...recent.map(({ id, name }) => ({
          label: name,
          onSelect: () =>
            void navigate({
              to: "/project/$projectId",
              params: { projectId: id },
            }),
        })),
        ...(recent.length ? (["separator"] as const) : []),
        {
          label: "All projects",
          onSelect: () => void navigate({ to: "/projects" }),
        },
      ],
    },
    "separator",
    item("Save", "file.save"),
    item("Compile", "file.compile"),
    item("Download ZIP", "file.download"),
    "separator",
    {
      label: "Share…",
      onSelect: () => workspace.update({ shareDialogOpen: true }),
    },
    item("Settings", "panel.settings"),
  ];
}

function Items({
  items,
  commands,
}: {
  items: Item[];
  commands: WorkspaceCommands;
}) {
  const workspace = useWorkspace();
  const shortcut = useShortcuts();
  // What the editor offers changes with the file and its mode.
  useWorkspaceState(() => workspace.editorActions);

  return items.map((entry, index) => {
    if (entry === "separator") return <MenubarSeparator key={index} />;
    const { label } = entry;
    if ("items" in entry)
      return (
        <MenubarSub key={label}>
          <MenubarSubTrigger>{label}</MenubarSubTrigger>
          <MenubarSubContent className="min-w-44">
            <Items items={entry.items} commands={commands} />
          </MenubarSubContent>
        </MenubarSub>
      );
    if ("onSelect" in entry)
      return (
        <MenubarItem
          key={`${index} ${label}`}
          value={`${index} ${label}`}
          disabled={entry.disabled}
          onSelect={entry.onSelect}
        >
          <span className="max-w-64 truncate">{label}</span>
        </MenubarItem>
      );
    const command = commands.list.find(({ id }) => id === entry.command);
    const keys = shortcut(entry.command);
    return (
      <MenubarItem
        key={entry.command}
        value={entry.command}
        disabled={command?.enabled?.() === false}
        onSelect={() => void commands.run(entry.command)}
      >
        {label}
        {keys && <MenubarShortcut>{keys}</MenubarShortcut>}
      </MenubarItem>
    );
  });
}
