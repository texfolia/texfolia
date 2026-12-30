import { FileText } from "lucide-react";
import { memo } from "react";

import { Button } from "#components/ui/button.tsx";
import { Dock, DockPanelTools } from "#components/ui/dock/dock.tsx";
import type { DockPanel } from "#components/ui/dock/types.ts";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "#components/ui/dropdown-menu.tsx";
import {
  isToolPanelId,
  toolPanelIds,
  toolPanels,
} from "#lib/projects/dock-layout.ts";
import { isSidebarTool } from "#lib/projects/sidebar-layout.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { mainNodeOf } from "#lib/projects/workspace-state.ts";

import { ProjectDockCreateEntry } from "./create-entry-dialog.tsx";
import { PanelSlot } from "./panels.tsx";
import { type SidebarDrop, sidebarTargets } from "./sidebar-drag.ts";
import { toolIcons, ToolMenu } from "./tool-menu.tsx";

export function ProjectDock({
  onPreview,
}: {
  onPreview: (drop: SidebarDrop | null) => void;
}) {
  const workspace = useWorkspace();
  const layout = useWorkspaceState((state) => state.layout);
  return (
    <>
      <Dock
        aria-label="Workspace dock"
        layout={layout}
        externalTargets={(panel, source) =>
          sidebarTargets(workspace, onPreview, panel, source)
        }
        onLayoutChange={(next) => workspace.setLayout(next)}
        Panel={WorkspacePanel}
        TabIcon={TabIcon}
        NewMenu={NewMenu}
        empty={<EmptyDock />}
      />
      <ProjectDockCreateEntry />
    </>
  );
}

const WorkspacePanel = memo(function WorkspacePanel({
  panel,
}: {
  panel: DockPanel;
}) {
  return (
    <>
      {isSidebarTool(panel.component) && (
        <DockPanelTools>
          <ToolMenu id={panel.component} />
        </DockPanelTools>
      )}
      <PanelSlot id={panel.id} />
    </>
  );
});

function TabIcon({ panel }: { panel: DockPanel }) {
  const Icon = isToolPanelId(panel.component)
    ? toolIcons[panel.component]
    : FileText;
  return (
    <Icon
      className="size-3.5 shrink-0 stroke-[1.75] opacity-70"
      aria-hidden="true"
    />
  );
}

function NewMenu({ groupId }: { groupId?: string }) {
  const workspace = useWorkspace();
  const canWrite = useProject((project) => project.canWrite);
  const create = (kind: "text" | "folder") =>
    workspace.update({ createEntryRequest: { kind, groupId } });
  return (
    <>
      {canWrite && (
        <>
          <DropdownMenuItem value="new-file" onSelect={() => create("text")}>
            New file…
          </DropdownMenuItem>
          <DropdownMenuItem
            value="new-folder"
            onSelect={() => create("folder")}
          >
            New folder…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      {toolPanelIds
        .filter((id) => id !== "settings")
        .map((id) => (
          <DropdownMenuItem
            key={id}
            value={`tool:${id}`}
            onSelect={() => workspace.openToolPanel(id, groupId)}
          >
            {toolPanels[id].title}
          </DropdownMenuItem>
        ))}
    </>
  );
}

function EmptyDock() {
  const workspace = useWorkspace();
  const main = useProject(mainNodeOf);
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <p className="text-muted-foreground text-xs">No open tabs</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {main && (
          <Button
            type="button"
            variant="outline"
            onClick={() => workspace.openFile(main.id, true)}
          >
            Open {main.path}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          onClick={() => workspace.openToolPanel("project")}
        >
          Browse files
        </Button>
      </div>
    </div>
  );
}
