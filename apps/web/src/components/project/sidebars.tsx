import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/react/resizable";
import type { ReactNode } from "react";

import {
  maxSidebarSize,
  minSidebarSize,
  type Side,
} from "#lib/projects/sidebar-layout.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import { PanelSlot } from "./panels.tsx";
import type { SidebarDrop } from "./sidebar-drag.ts";

import dockStyles from "#components/ui/dock/dock.module.css";

function SidebarPane({ side, target }: { side: Side; target: boolean }) {
  const { active, collapsed, panels } = useWorkspaceState(
    (state) => state.sidebars[side],
  );
  return (
    <ResizablePanel
      id={`sidebar-${side}`}
      aria-label={side === "left" ? "Left sidebar" : "Right sidebar"}
      data-sidebar={side}
      data-drop-target={target ? "" : undefined}
      minSize={panels.length ? minSidebarSize : 0}
      maxSize={panels.length ? maxSidebarSize : 0}
      collapsible
      className="data-drop-target:after:bg-primary/12 data-drop-target:after:inset-ring-primary relative flex min-h-0 min-w-0 flex-col overflow-hidden data-drop-target:after:pointer-events-none data-drop-target:after:absolute data-drop-target:after:inset-0 data-drop-target:after:inset-ring"
    >
      {active && !collapsed && <PanelSlot id={active} />}
    </ResizablePanel>
  );
}

export function WorkspaceSidebars({
  children,
  preview,
}: {
  children: ReactNode;
  preview: SidebarDrop | null;
}) {
  const workspace = useWorkspace();
  const { left, right } = useWorkspaceState((state) => state.sidebars);
  const start = left.collapsed ? 0 : left.size;
  const end = right.collapsed ? 0 : right.size;
  return (
    <Resizable
      aria-label="Workspace columns"
      className="h-full min-h-0 w-full"
      layout={[start, 100 - start - end, end]}
      onLayoutChange={(sizes) => workspace.resizeSidebars(sizes)}
    >
      <SidebarPane
        side="left"
        target={preview?.side === "left" && preview.area === "body"}
      />
      <ResizableHandle
        aria-label="Resize left sidebar"
        className={dockStyles.splitHandle}
        disabled={!left.panels.length}
      />
      <ResizablePanel
        minSize={100 - 2 * maxSidebarSize}
        className="flex min-h-0 min-w-0 flex-col overflow-hidden"
      >
        {children}
      </ResizablePanel>
      <ResizableHandle
        aria-label="Resize right sidebar"
        className={dockStyles.splitHandle}
        disabled={!right.panels.length}
      />
      <SidebarPane
        side="right"
        target={preview?.side === "right" && preview.area === "body"}
      />
    </Resizable>
  );
}
