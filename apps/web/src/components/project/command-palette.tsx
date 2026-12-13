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

import { useWorkspace } from "#/components/project/workspace-context";

export function CommandPalette() {
  const ws = useWorkspace();
  const [open, setOpen] = createSignal(false);

  function handleAction(value: string) {
    setOpen(false);
    if (value.startsWith("file:")) {
      ws.openFile(value.slice("file:".length));
      return;
    }
    switch (value) {
      case "save":
        void ws.save();
        break;
      case "compile":
        void ws.compile();
        break;
      case "clean-build":
        void ws.compile({ clean: true });
        break;
      case "search":
        ws.openSearch();
        break;
      case "toggle-agent":
        ws.setLeftOpen((value) => !value);
        break;
      case "panel-outline":
        ws.setRightPanel("outline");
        break;
      case "panel-collaboration":
        ws.setRightPanel("collaboration");
        break;
      case "panel-git":
        ws.setRightPanel("git");
        break;
      case "panel-files":
        ws.setRightPanel("files");
        break;
    }
  }

  return (
    <Dialog open={open()} onOpenChange={(next) => setOpen(next)}>
      <DialogTrigger shortcut="mod+k">
        Command palette
        <DialogShortcut />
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
                disabled={!ws.canWrite() || ws.saving() || ws.building()}
              >
                Save
                <CommandShortcut />
              </CommandItem>
              <CommandItem
                value="compile"
                shortcut="mod+shift+b"
                disabled={!ws.canWrite() || !ws.mainFile() || ws.building()}
              >
                Compile
                <CommandShortcut />
              </CommandItem>
              <CommandItem
                value="clean-build"
                disabled={!ws.canWrite() || !ws.mainFile() || ws.building()}
              >
                Clean build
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
              <CommandItem value="panel-files" shortcut="mod+shift+e">
                Show Files panel
                <CommandShortcut />
              </CommandItem>
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup>
              <CommandGroupLabel>Files</CommandGroupLabel>
              <For each={ws.files()}>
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
