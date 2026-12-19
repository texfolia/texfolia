import { Search } from "@lucide/solid";
import {
  createFormatForAria,
  createFormatForDisplay,
} from "@tanstack/solid-hotkeys";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@ui-sdk/solid/command";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/solid/popover";
import { For, Show } from "solid-js";

import { editorActionGroups } from "~/components/editor/editor-actions-toolbar";
import {
  isToolPanelId,
  toolPanelIds,
  toolPanels,
} from "~/lib/projects/dock-layout";
import {
  editorShortcuts,
  projectShortcuts,
  toolShortcuts,
  type EditorActionId,
} from "~/lib/projects/shortcuts";
import { useProject } from "~/providers/project-provider";

import { toggleToolCommands, useProjectCommands } from "./project-commands";

const editorActions = editorActionGroups.flat();

function isEditorAction(value: string): value is EditorActionId {
  return Object.hasOwn(editorShortcuts, value);
}

function Hint(props: {
  hotkey: Parameters<ReturnType<typeof createFormatForDisplay>>[0];
}) {
  const display = createFormatForDisplay();
  return (
    <kbd class="text-muted-foreground ms-auto font-sans text-[11px]">
      {display(props.hotkey)}
    </kbd>
  );
}

export function ProjectCommandPalette() {
  const project = useProject();
  const commands = useProjectCommands();
  const display = createFormatForDisplay();
  const aria = createFormatForAria();
  const availableEditorActions = () =>
    editorActions.filter(({ id }) => commands.editorAction(id));

  function handleAction(value: string) {
    commands.setPaletteOpen(false);
    if (value.startsWith("file:")) {
      project.openFile(value.slice("file:".length));
      return;
    }
    if (value.startsWith("editor:")) {
      const id = value.slice("editor:".length);
      if (isEditorAction(id)) commands.runEditorAction(id);
      return;
    }
    if (isToolPanelId(value)) {
      if (toggleToolCommands.has(value)) project.toggleToolPanel(value);
      else project.openToolPanel(value);
      return;
    }
    switch (value) {
      case "save":
        void project.save();
        break;
      case "compile":
        void project.compile();
        break;
      case "toggle-bottom":
        project.toggleBottomPanel();
        break;
      case "panel-problems":
        project.toggleBottomPanel("problems");
        break;
      case "panel-output":
        project.showBottomPanel("output");
        break;
    }
  }

  return (
    <Popover
      open={commands.paletteOpen()}
      onOpenChange={commands.setPaletteOpen}
    >
      <PopoverTrigger
        aria-label="Command palette"
        aria-keyshortcuts={aria(projectShortcuts.palette)}
        title={`Command palette (${display(projectShortcuts.palette)})`}
        class="border-border bg-muted/50 text-muted-foreground flex h-7 w-full items-center gap-2 rounded-md border px-2 text-start text-xs shadow-inner"
      >
        <Search class="size-3.5 shrink-0" aria-hidden="true" />
        <span class="flex-1 truncate">Search commands and files</span>
        <Hint hotkey={projectShortcuts.palette} />
      </PopoverTrigger>
      <PopoverContent
        aria-label="Command palette"
        align="center"
        side="bottom"
        sideOffset={-28}
        collisionPadding={0}
        initialFocus='[data-slot="command-input"]'
        class="w-(--anchor-width) max-w-none overflow-visible rounded-md border-0 bg-transparent p-0 shadow-none"
      >
        <Command
          onAction={handleAction}
          onQueryChange={(_query, details) => {
            if (details.reason === "escape-key") commands.setPaletteOpen(false);
          }}
          class="w-full max-w-none gap-0 overflow-visible rounded-none border-0 bg-transparent p-0 shadow-none"
        >
          <div class="relative">
            <span class="text-muted-foreground pointer-events-none absolute inset-y-0 start-[9px] flex items-center">
              <Search class="size-3.5" aria-hidden="true" />
            </span>
            <CommandInput
              aria-label="Search commands and files"
              placeholder="Search commands and files"
              class="border-ring bg-muted text-foreground block h-7 w-full rounded-md border ps-[1.875rem] pe-2 text-xs shadow-inner outline-none focus-visible:outline-none"
            />
          </div>
          <CommandList class="border-border bg-popover text-popover-foreground mt-1 max-h-[min(28rem,60vh)] w-full overflow-y-auto rounded-md border p-1 shadow-md">
            <CommandEmpty class="px-2 py-3 text-sm">
              No matching commands or files.
            </CommandEmpty>
            <CommandGroup>
              <CommandGroupLabel>Actions</CommandGroupLabel>
              <CommandItem
                value="save"
                label="Save"
                disabled={!commands.canSave()}
              >
                Save <Hint hotkey={projectShortcuts.save} />
              </CommandItem>
              <CommandItem
                value="compile"
                label="Compile"
                disabled={!commands.canCompile()}
              >
                Compile <Hint hotkey={projectShortcuts.compile} />
              </CommandItem>
              <CommandItem value="search" label="Search in project">
                Search in project <Hint hotkey={toolShortcuts.search} />
              </CommandItem>
            </CommandGroup>
            <Show when={availableEditorActions().length}>
              <CommandSeparator />
              <CommandGroup>
                <CommandGroupLabel>Editor</CommandGroupLabel>
                <For each={availableEditorActions()}>
                  {(action) => (
                    <CommandItem
                      value={`editor:${action.id}`}
                      label={action.label}
                      disabled={!commands.editorActionEnabled(action.id)}
                    >
                      {action.label}{" "}
                      <Hint hotkey={editorShortcuts[action.id]} />
                    </CommandItem>
                  )}
                </For>
              </CommandGroup>
            </Show>
            <CommandSeparator />
            <CommandGroup>
              <CommandGroupLabel>Panels</CommandGroupLabel>
              <For each={toolPanelIds.filter((id) => id !== "search")}>
                {(id) => {
                  const label = `${toggleToolCommands.has(id) ? "Toggle" : "Show"} ${toolPanels[id].title} panel`;
                  return (
                    <CommandItem value={id} label={label}>
                      {label} <Hint hotkey={toolShortcuts[id]} />
                    </CommandItem>
                  );
                }}
              </For>
              <CommandItem value="toggle-bottom" label="Toggle bottom panel">
                Toggle bottom panel <Hint hotkey={projectShortcuts.bottom} />
              </CommandItem>
              <CommandItem value="panel-problems" label="Toggle Problems">
                Toggle Problems <Hint hotkey={projectShortcuts.problems} />
              </CommandItem>
              <CommandItem value="panel-output">Show Output</CommandItem>
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup>
              <CommandGroupLabel>Files</CommandGroupLabel>
              <For each={project.files()}>
                {(file) => (
                  <CommandItem value={`file:${file.id}`} label={file.path}>
                    {file.path}
                  </CommandItem>
                )}
              </For>
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
