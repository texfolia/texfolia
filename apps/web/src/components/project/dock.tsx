import { FileDiffIcon, ViewIcon } from "@hugeicons/core-free-icons";
import { memo } from "react";

import { Button } from "#components/ui/button.tsx";
import { Dock } from "#components/ui/dock/dock.tsx";
import type { DockPanel } from "#components/ui/dock/types.ts";
import { Icon, type IconSvgElement } from "#components/ui/icon.tsx";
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
import { mainNodeOf } from "#lib/projects/workspace-state.ts";

import { CommandItems } from "./command-items.tsx";
import { ProjectDockCreateEntry } from "./create-entry-dialog.tsx";
import { PanelSlot } from "./panels.tsx";
import { type SidebarDrop, sidebarTargets } from "./sidebar-drag.ts";

export function ProjectDock({
  commands,
  onPreview,
}: {
  commands: WorkspaceCommands;
  onPreview: (drop: SidebarDrop | null) => void;
}) {
  const workspace = useWorkspace();
  const shortcut = useShortcuts();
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
        newMenu={(groupId) => (
          <CommandItems
            commands={commands}
            items={[
              {
                label: "New file…",
                command: "file.new",
                onSelect: () =>
                  workspace.update({
                    createEntryRequest: { kind: "text", groupId },
                  }),
              },
              { label: "New folder…", command: "file.newFolder" },
              { label: "Open file…", command: "file.open" },
              "separator",
              { label: "Search in project", command: "panel.search" },
              { label: "Command palette", command: "palette.open" },
            ]}
          />
        )}
        splitShortcuts={{
          right: shortcut("view.splitRight"),
          left: shortcut("view.splitLeft"),
          top: shortcut("view.splitUp"),
          bottom: shortcut("view.splitDown"),
        }}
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
  return <PanelSlot id={panel.id} />;
});

const tabIcons: Record<string, IconSvgElement> = {
  preview: ViewIcon,
  diff: FileDiffIcon,
};

function TabIcon({ panel }: { panel: DockPanel }) {
  const icon = tabIcons[panel.component];
  const className = "size-3.5 shrink-0 opacity-70";
  return icon ? (
    <Icon icon={icon} className={className} />
  ) : (
    <FileIcon name={panel.title} className={className} />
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
