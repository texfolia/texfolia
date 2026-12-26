import {
  addDockPanel,
  removeDockPanel,
} from "../components/ui/dock/operations.ts";
import type { DockLayout } from "../components/ui/dock/types.ts";
import { isToolPanelId, toolPanel, type ToolPanelId } from "./dock-layout.ts";

export type Side = "left" | "right";
export type SidebarTool = Exclude<ToolPanelId, "settings">;
export type Sidebar = {
  panels: SidebarTool[];
  active: SidebarTool | null;
  collapsed: boolean;
  size: number;
};
export type Sidebars = Record<Side, Sidebar>;
export type BottomPanel = {
  display: "open" | "closed" | "moved";
  tab: "problems" | "output";
  size: number;
};
export const defaultBottom: BottomPanel = {
  display: "closed",
  tab: "problems",
  size: 30,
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
    typeof value === "string" && value !== "settings" && isToolPanelId(value)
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

export function sidebarFor({ left, right }: Sidebars, id: SidebarTool) {
  if (left.panels.includes(id)) return "left";
  if (right.panels.includes(id)) return "right";
  return null;
}

function without(side: Sidebar, id: SidebarTool): Sidebar {
  const index = side.panels.indexOf(id);
  if (index < 0) return side;
  const panels = side.panels.toSpliced(index, 1);
  const active =
    side.active === id ? (panels[index] ?? panels.at(-1) ?? null) : side.active;
  return { ...side, panels, active, collapsed: side.collapsed || !active };
}

export function reconcileSidebars(
  sidebars: Sidebars,
  layout: DockLayout,
): Sidebars {
  let next = sidebars;
  for (const id of Object.keys(layout.panels)) {
    if (!isSidebarTool(id)) continue;
    const side = sidebarFor(next, id);
    if (side) next = { ...next, [side]: without(next[side], id) };
  }
  return next;
}

export function moveTool(
  { layout, sidebars, bottom }: WorkspaceLayout,
  id: SidebarTool,
  target: Side | "center",
  index?: number,
): WorkspaceLayout {
  if (id === "problems") bottom = { ...bottom, display: "moved" };
  if (target === "center") {
    const next = addDockPanel(layout, toolPanel(id));
    return {
      bottom,
      layout: next,
      sidebars: reconcileSidebars(sidebars, next),
    };
  }
  const from = sidebarFor(sidebars, id);
  const destination = sidebars[target];
  const panels = destination.panels.filter((panel) => panel !== id);
  panels.splice(index ?? panels.length, 0, id);
  const next = { ...sidebars };
  if (from && from !== target) next[from] = without(next[from], id);
  next[target] =
    from === target
      ? { ...destination, panels }
      : { ...destination, panels, active: id, collapsed: false };
  return { bottom, layout: removeDockPanel(layout, id), sidebars: next };
}

export function moveToBottom({
  layout,
  sidebars,
  bottom,
}: WorkspaceLayout): WorkspaceLayout {
  return {
    layout: removeDockPanel(layout, "problems"),
    sidebars: {
      left: without(sidebars.left, "problems"),
      right: without(sidebars.right, "problems"),
    },
    bottom: { ...bottom, display: "open" },
  };
}

export function resizeSidebar(side: Sidebar, size: number): Sidebar {
  if (!side.active || size === 0)
    return side.collapsed ? side : { ...side, collapsed: true };
  return { ...side, collapsed: false, size };
}
