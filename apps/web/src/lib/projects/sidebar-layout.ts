import type { DockLayout } from "#components/ui/dock/types.ts";

import { isToolPanelId, type ToolPanelId } from "./dock-layout.ts";

export type Side = "left" | "right";
/** Panels that live in a sidebar. Problems and output live at the bottom. */
export type SidebarTool = Exclude<ToolPanelId, "settings" | "problems">;
export type Sidebar = {
  panels: SidebarTool[];
  active: SidebarTool | null;
  collapsed: boolean;
  size: number;
};
export type Sidebars = Record<Side, Sidebar>;
export type BottomPanel = {
  open: boolean;
  tab: "problems" | "output";
  size: number;
};
export const defaultBottom: BottomPanel = {
  open: false,
  tab: "problems",
  size: 24,
};
export type WorkspaceLayout = {
  layout: DockLayout;
  sidebars: Sidebars;
  bottom: BottomPanel;
};

export const minSidebarSize = 16;
export const maxSidebarSize = 38;

export function isSidebarTool(value: unknown): value is SidebarTool {
  return (
    typeof value === "string" &&
    value !== "settings" &&
    value !== "problems" &&
    isToolPanelId(value)
  );
}

export function defaultSidebars(): Sidebars {
  return {
    left: {
      panels: ["project", "search", "outline", "symbols", "git", "review"],
      active: "project",
      collapsed: false,
      size: 24,
    },
    right: {
      panels: ["chats", "agent"],
      active: "agent",
      collapsed: true,
      size: 28,
    },
  };
}

export function sidebarFor({ left }: Sidebars, id: SidebarTool): Side {
  return left.panels.includes(id) ? "left" : "right";
}

function without(side: Sidebar, id: SidebarTool): Sidebar {
  const index = side.panels.indexOf(id);
  if (index < 0) return side;
  const panels = side.panels.toSpliced(index, 1);
  const active =
    side.active === id ? (panels[index] ?? panels.at(-1) ?? null) : side.active;
  return { ...side, panels, active, collapsed: side.collapsed || !active };
}

export function moveTool(
  sidebars: Sidebars,
  id: SidebarTool,
  target: Side,
  index?: number,
): Sidebars {
  const from = sidebarFor(sidebars, id);
  const destination = sidebars[target];
  const panels = destination.panels.filter((panel) => panel !== id);
  panels.splice(index ?? panels.length, 0, id);
  if (from === target)
    return { ...sidebars, [target]: { ...destination, panels } };
  return {
    ...sidebars,
    [from]: without(sidebars[from], id),
    [target]: { ...destination, panels, active: id, collapsed: false },
  };
}

export function resizeSidebar(side: Sidebar, size: number): Sidebar {
  if (!side.active || size === 0)
    return side.collapsed ? side : { ...side, collapsed: true };
  return { ...side, collapsed: false, size };
}
