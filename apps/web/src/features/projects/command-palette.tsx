import { Search } from "@lucide/solid";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@ui-sdk/solid/command";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogShortcut,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { createSignal, For } from "solid-js";

import { useProject } from "#/features/projects/project-provider";

export function CommandPalette() {
  const project = useProject();
  const [open, setOpen] = createSignal(false);

  function handleAction(value: string) {
    setOpen(false);
    if (value.startsWith("file:")) {
      project.openFile(value.slice("file:".length));
      return;
    }
    switch (value) {
      case "save":
        void project.save();
        break;
      case "compile":
        void project.compile();
        break;
      case "search":
        project.openSearch();
        break;
      case "toggle-agent":
        project.setLeftOpen(!project.state.leftOpen);
        break;
      case "panel-outline":
        project.setRightPanel("outline");
        break;
      case "panel-collaboration":
        project.setRightPanel("collaboration");
        break;
      case "panel-git":
        project.setRightPanel("git");
        break;
      case "panel-project":
        project.setRightPanel("project");
        break;
      case "toggle-bottom":
        project.toggleBottomPanel();
        break;
      case "panel-problems":
        project.showBottomPanel("problems");
        break;
      case "panel-output":
        project.showBottomPanel("output");
        break;
    }
  }

  return (
    <Dialog open={open()} onOpenChange={(next) => setOpen(next)}>
      <DialogTrigger
        shortcut="mod+k"
        aria-label="Command palette"
        title="Command palette"
      >
        <Search aria-hidden="true" />
        <DialogShortcut class="hidden sm:inline-flex" />
      </DialogTrigger>
      <DialogBackdrop />
      <DialogContent>
        <DialogTitle>Command palette</DialogTitle>
        <Command onAction={handleAction}>
          <CommandInput
            aria-label="Search commands and files"
            placeholder="Type a command or file name…"
          />
          <CommandEmpty>No matching commands or files.</CommandEmpty>
          <CommandList>
            <CommandGroup>
              <CommandGroupLabel>Actions</CommandGroupLabel>
              <CommandItem
                value="save"
                shortcut="mod+s"
                disabled={
                  !project.state.canWrite ||
                  project.state.saving ||
                  project.state.building
                }
              >
                Save
                <CommandShortcut />
              </CommandItem>
              <CommandItem
                value="compile"
                shortcut="mod+shift+b"
                disabled={
                  !project.state.canWrite ||
                  !project.mainFile() ||
                  project.state.building
                }
              >
                Compile
                <CommandShortcut />
              </CommandItem>
              <CommandItem value="search" shortcut="mod+shift+f">
                Search in project
                <CommandShortcut />
              </CommandItem>
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup>
              <CommandGroupLabel>Panels</CommandGroupLabel>
              <CommandItem value="toggle-agent" shortcut="mod+shift+a">
                Toggle Agent sidebar
                <CommandShortcut />
              </CommandItem>
              <CommandItem value="panel-outline" shortcut="mod+shift+o">
                Show Outline panel
                <CommandShortcut />
              </CommandItem>
              <CommandItem value="panel-collaboration" shortcut="mod+shift+u">
                Show Collaboration panel
                <CommandShortcut />
              </CommandItem>
              <CommandItem value="panel-git" shortcut="mod+shift+g">
                Show Git panel
                <CommandShortcut />
              </CommandItem>
              <CommandItem value="panel-project" shortcut="mod+shift+e">
                Show Project panel
                <CommandShortcut />
              </CommandItem>
              <CommandItem value="toggle-bottom" shortcut="mod+j">
                Toggle bottom panel
                <CommandShortcut />
              </CommandItem>
              <CommandItem value="panel-problems" shortcut="mod+shift+m">
                Show Problems
                <CommandShortcut />
              </CommandItem>
              <CommandItem value="panel-output">Show Output</CommandItem>
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup>
              <CommandGroupLabel>Files</CommandGroupLabel>
              <For each={project.files()}>
                {(file) => (
                  <CommandItem value={`file:${file.id}`}>
                    {file.path}
                  </CommandItem>
                )}
              </For>
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
