import { announce, isRTL } from "@ui-sdk/core";

import type { DockPanel } from "#lib/components/ui/dock/types.ts";
import {
  isSidebarTool,
  type Side,
  type SidebarTool,
} from "#lib/projects/sidebar-layout.ts";
import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.ts";

export type SidebarDrop = {
  side: Side;
  id: SidebarTool;
  index: number;
  area: "footer" | "body";
};

function contains(rect: DOMRect, x: number, y: number) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

export function sidebarTargets(
  workspace: ProjectWorkspaceState,
  preview: (drop: SidebarDrop | null) => void,
  panel: DockPanel,
  source: HTMLElement,
) {
  const root = source.closest("main");
  if (!root || !isSidebarTool(panel.component) || panel.component !== panel.id)
    return;
  const id = panel.component;
  const rtl = isRTL(source);
  const initialTargets = (["left", "right"] as const).map((side) => {
    const footer = root.querySelector(`[data-sidebar-controls="${side}"]`)!;
    const body = root.querySelector(`[data-sidebar="${side}"]`)!;
    const centers = Array.from(
      footer.querySelectorAll<HTMLElement>("[data-tool]"),
    )
      .filter((button) => button.dataset.tool !== id)
      .map((button) => {
        const rect = button.getBoundingClientRect();
        return rect.left + rect.width / 2;
      });
    return {
      side,
      footer: footer.getBoundingClientRect(),
      body: body.getBoundingClientRect(),
      centers,
    };
  });

  function hit(x: number, y: number): SidebarDrop | null {
    for (const { side, footer, body, centers } of initialTargets) {
      if (contains(footer, x, y)) {
        const index = centers.filter((middle) =>
          rtl ? x < middle : x > middle,
        ).length;
        return { side, id, index, area: "footer" };
      }
      const edge =
        Math.abs(x - body.left) <= 12 &&
        body.width === 0 &&
        y >= body.top &&
        y <= body.bottom;
      if (contains(body, x, y) || edge) {
        const current = workspace.state.sidebars[side].panels.indexOf(id);
        return {
          side,
          id,
          area: "body",
          index: current < 0 ? centers.length : current,
        };
      }
    }
    return null;
  }

  let target: SidebarDrop | null = null;
  return {
    move(x: number, y: number) {
      const next = hit(x, y);
      if (
        next?.side !== target?.side ||
        next?.index !== target?.index ||
        next?.area !== target?.area
      ) {
        target = next;
        preview(next);
      }
      return !!target;
    },
    end(commit: boolean) {
      if (!target) return;
      preview(null);
      if (!commit) return;
      if (
        target.area === "body" &&
        workspace.state.sidebars[target.side].panels.includes(id)
      )
        workspace.selectSidebar(target.side, id);
      else workspace.moveTool(id, target.side, target.index);
      announce(
        `Moved ${panel.title} to the ${target.side} sidebar, position ${target.index + 1}`,
      );
    },
  };
}
