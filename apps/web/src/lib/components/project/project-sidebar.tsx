import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/react/resizable";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "#lib/components/ui/button.tsx";
import { toolPanels } from "#lib/projects/dock-layout.ts";
import {
  maxSidebarSize,
  minSidebarSize,
  type Side,
} from "#lib/projects/sidebar-layout.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import type { SidebarDrop } from "./sidebar-drag.ts";
import { ToolMenu } from "./tool-menu.tsx";
import { PanelSlot } from "./workspace-panels.tsx";

import dockStyles from "#lib/components/ui/dock/dock.module.css";
import styles from "./project-panels.module.css";

function SidebarPane({ side, target }: { side: Side; target: boolean }) {
  const workspace = useWorkspace();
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
      className={styles.sidebarPane}
    >
      {active && !collapsed && (
        <>
          <div className={styles.sidebarHeader}>
            <div
              className={styles.sidebarTitle}
              onPointerDown={(event) =>
                workspace.dragToolPanel(
                  active,
                  event.nativeEvent,
                  event.currentTarget,
                )
              }
            >
              {toolPanels[active].title}
            </div>
            <ToolMenu id={active} side={side} />
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Collapse ${side} sidebar`}
              onClick={() => workspace.selectSidebar(side, null)}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
          <div className="min-h-0 flex-1">
            <PanelSlot id={active} />
          </div>
        </>
      )}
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
        className={styles.workspacePane}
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
