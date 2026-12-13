import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/solid/toolbar";

import { CommandPalette } from "#/components/project/command-palette";
import { ShareDialog } from "#/components/project/share-dialog";
import { useWorkspace } from "#/components/project/workspace-context";

export function ProjectHeader() {
  const ws = useWorkspace();

  return (
    <header class="border-border flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5">
      <div class="flex min-w-0 items-center gap-3">
        <a href="/projects">Projects</a>
        <h1 class="truncate">{ws.project.name}</h1>
      </div>
      <Toolbar aria-label="Project actions">
        <CommandPalette />
        <ToolbarSeparator />
        <ToolbarButton
          disabled={!ws.canWrite() || ws.saving() || ws.building()}
          onClick={() => void ws.save()}
        >
          Save
        </ToolbarButton>
        <ShareDialog projectId={ws.project.id} />
        <ToolbarSeparator />
        <ToolbarButton
          data-variant="solid"
          disabled={!ws.canWrite() || !ws.mainFile() || ws.building()}
          onClick={() => void ws.compile()}
        >
          Compile
        </ToolbarButton>
        <ToolbarButton
          disabled={!ws.canWrite() || !ws.mainFile() || ws.building()}
          onClick={() => void ws.compile({ clean: true })}
        >
          Clean build
        </ToolbarButton>
      </Toolbar>
    </header>
  );
}
