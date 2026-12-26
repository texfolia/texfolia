import { ChevronDown } from "lucide-react";

import * as Menu from "#lib/components/ui/menu.tsx";
import { toolPanels } from "#lib/projects/dock-layout.ts";
import type { Side, SidebarTool } from "#lib/projects/sidebar-layout.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import dockStyles from "#lib/components/ui/dock/dock.module.css";

export function ToolMenu({
  id,
  side,
}: {
  id: SidebarTool;
  side?: Side | "bottom";
}) {
  const workspace = useWorkspace();
  const panels = useWorkspaceState((state) =>
    side && side !== "bottom" ? state.sidebars[side].panels : undefined,
  );
  const index = panels?.indexOf(id) ?? -1;
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`Move ${toolPanels[id].title}`}
        className={dockStyles.tabTool}
      >
        <ChevronDown size={14} aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Content align="end">
        {side !== "left" && (
          <Menu.Item
            value="left"
            onSelect={() => workspace.moveTool(id, "left")}
          >
            Move to left sidebar
          </Menu.Item>
        )}
        {side && (
          <Menu.Item
            value="center"
            onSelect={() => workspace.moveTool(id, "center")}
          >
            Move to center
          </Menu.Item>
        )}
        {side !== "right" && (
          <Menu.Item
            value="right"
            onSelect={() => workspace.moveTool(id, "right")}
          >
            Move to right sidebar
          </Menu.Item>
        )}
        {id === "problems" && side !== "bottom" && (
          <Menu.Item value="bottom" onSelect={() => workspace.returnToBottom()}>
            Move to bottom
          </Menu.Item>
        )}
        {side && side !== "bottom" && panels && panels.length > 1 && (
          <>
            <Menu.Separator />
            <Menu.Item
              value="earlier"
              disabled={index === 0}
              onSelect={() => workspace.moveTool(id, side, index - 1)}
            >
              Move earlier in footer
            </Menu.Item>
            <Menu.Item
              value="later"
              disabled={index === panels.length - 1}
              onSelect={() => workspace.moveTool(id, side, index + 1)}
            >
              Move later in footer
            </Menu.Item>
          </>
        )}
      </Menu.Content>
    </Menu.Root>
  );
}
