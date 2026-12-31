import { Menu01Icon } from "@hugeicons/core-free-icons";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { Button } from "#components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu.tsx";
import { Icon } from "#components/ui/icon.tsx";
import {
  Menubar,
  MenubarContent,
  MenubarMenu,
  MenubarTrigger,
} from "#components/ui/menubar.tsx";
import type {
  WorkspaceCommandId,
  WorkspaceCommands,
} from "#lib/projects/commands.ts";
import { navigationQuery } from "#lib/projects/projects.functions.ts";
import { useWorkspace } from "#lib/projects/workspace-context.ts";

import { type CommandItem, CommandItems } from "./command-items.tsx";

const item = (label: string, command: WorkspaceCommandId): CommandItem => ({
  label,
  command,
});

const editMenu: CommandItem[] = [
  item("Undo", "editor.undo"),
  item("Redo", "editor.redo"),
  "separator",
  item("Find", "editor.find"),
  item("Find in project", "panel.search"),
  "separator",
  item("Ask agent about selection", "editor.ask"),
];

const viewMenu: CommandItem[] = [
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
  {
    label: "Split",
    items: [
      item("Split right", "view.splitRight"),
      item("Split left", "view.splitLeft"),
      item("Split up", "view.splitUp"),
      item("Split down", "view.splitDown"),
    ],
  },
  "separator",
  item("Problems", "panel.problems"),
  item("Output", "panel.output"),
  item("Toggle bottom panel", "view.toggleBottom"),
  "separator",
  item("Show in PDF", "editor.locate"),
];

const insertMenu: CommandItem[] = [
  item("Figure", "editor.figure"),
  item("Table", "editor.table"),
  item("Citation", "editor.cite"),
  "separator",
  item("Comment", "editor.comment"),
  item("Suggestion", "editor.suggest"),
];

const formatMenu: CommandItem[] = [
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

const helpMenu: CommandItem[] = [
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
      <Menubar aria-label="Menu bar" className="max-md:hidden">
        {menus.map(({ label, items }) => (
          <MenubarMenu key={label} onOpenChange={() => setOpened(true)}>
            <MenubarTrigger>{label}</MenubarTrigger>
            <MenubarContent className="w-auto min-w-48" sideOffset={4}>
              <CommandItems items={items} commands={commands} />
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
          <Icon icon={Menu01Icon} />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto min-w-40">
          <CommandItems items={menus} commands={commands} />
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

function useFileMenu(opened: boolean): CommandItem[] {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const { data } = useQuery({ ...navigationQuery, enabled: opened });
  const recent = (data?.recentProjects ?? []).filter(
    ({ id }) => id !== workspace.projectId,
  );
  return [
    item("New file…", "file.new"),
    item("New folder…", "file.newFolder"),
    "separator",
    item("Open file…", "file.open"),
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
    "separator",
    item("Download PDF", "file.downloadPdf"),
    item("Download ZIP", "file.download"),
    "separator",
    {
      label: "Share…",
      onSelect: () => workspace.update({ shareDialogOpen: true }),
    },
    item("Settings", "panel.settings"),
  ];
}
