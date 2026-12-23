import { useSelector } from "@tanstack/react-store";
import { FileText } from "lucide-react";
import { memo } from "react";

import { Button } from "#lib/components/ui/button.tsx";
import { Dock } from "#lib/components/ui/dock/dock.tsx";
import type { DockPanel } from "#lib/components/ui/dock/types.ts";
import * as Menu from "#lib/components/ui/menu.tsx";
import {
  isToolPanelId,
  toolPanelIds,
  toolPanels,
} from "#lib/projects/dock-layout.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { mainNodeOf } from "#lib/projects/workspace-state.ts";

import { FilePreview } from "./file-preview.tsx";
import { ProjectDockCreateEntry } from "./project-dock-create-entry.tsx";
import { ProjectEditor } from "./project-editor.tsx";
import { ProjectPdfPanel } from "./project-pdf-panel.tsx";
import { ProjectToolPanel } from "./project-tool-panel.tsx";
import { toolIcons } from "./tool-icons.ts";

export function ProjectDock() {
  const workspace = useWorkspace();
  const layout = useWorkspaceState((state) => state.layout);
  return (
    <>
      <Dock
        aria-label="Workspace dock"
        layout={layout}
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
  const { component, id, title, params } = panel;
  if (isToolPanelId(component)) return <ProjectToolPanel id={component} />;
  if (component === "generated")
    return <ProjectPdfPanel path={String(params?.path ?? title)} />;
  if (component === "preview")
    return <SourcePreview nodeId={id.replace(/^preview:/, "")} />;
  if (component === "editor") return <ProjectEditor key={id} nodeId={id} />;
  return null;
});

function SourcePreview({ nodeId }: { nodeId: string }) {
  const { projectId, texts } = useWorkspace();
  const node = useProject(({ nodes }) => nodes.find(({ id }) => id === nodeId));
  const content = useSelector(texts, (known) => known[nodeId]?.text);
  if (!node) return null;
  return (
    <FilePreview
      path={node.path}
      content={content}
      url={`/api/sources/${projectId}/${nodeId}`}
    />
  );
}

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
          <Menu.Item value="new-file" onSelect={() => create("text")}>
            New file…
          </Menu.Item>
          <Menu.Item value="new-folder" onSelect={() => create("folder")}>
            New folder…
          </Menu.Item>
          <Menu.Separator />
        </>
      )}
      {toolPanelIds
        .filter((id) => id !== "settings")
        .map((id) => (
          <Menu.Item
            key={id}
            value={`tool:${id}`}
            onSelect={() => workspace.openToolPanel(id, groupId)}
          >
            {toolPanels[id].title}
          </Menu.Item>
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
            size="sm"
            variant="outline"
            onClick={() => workspace.openFile(main.id, true)}
          >
            Open {main.path}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => workspace.openToolPanel("project")}
        >
          Browse project files
        </Button>
      </div>
    </div>
  );
}
