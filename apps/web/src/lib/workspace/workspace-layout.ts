import * as v from "valibot";

import {
  normalizeDockLayout,
  type DockController,
  type DockLayout,
  type DockNode,
  type DockPanel,
} from "#/components/ui/dock-primitive";
import { scratchpadId } from "#/lib/collaboration/protocol";
import { hasSourcePreview } from "#/lib/storage";

const sidebarViewSchema = v.picklist([
  "files",
  "outline",
  "search",
  "git",
  "comments",
  "collaboration",
]);
export type SidebarView = v.InferOutput<typeof sidebarViewSchema>;
const panelViewSchema = v.picklist(["problems", "logs", "terminal"]);
export type PanelView = v.InferOutput<typeof panelViewSchema>;
export const panelHeightBounds = { min: 120, max: 640 };
export const sidebarWidthBounds = { min: 240, max: 600 };
const sidebarWidth = v.pipe(
  v.number(),
  v.minValue(sidebarWidthBounds.min),
  v.maxValue(sidebarWidthBounds.max),
);
const chromeSchema = v.object({
  historyOpen: v.optional(v.boolean(), false),
  historyWidth: v.optional(sidebarWidth, 240),
  agentsOpen: v.boolean(),
  agentsWidth: sidebarWidth,
  rightOpen: v.boolean(),
  rightWidth: sidebarWidth,
  rightView: sidebarViewSchema,
  // The bottom panel stays closed until the user opens it.
  panelOpen: v.optional(v.boolean(), false),
  panelHeight: v.optional(
    v.pipe(
      v.number(),
      v.minValue(panelHeightBounds.min),
      v.maxValue(panelHeightBounds.max),
    ),
    240,
  ),
  panelView: v.optional(panelViewSchema, "problems"),
});
export type WorkspaceChrome = v.InferOutput<typeof chromeSchema>;
export const defaultWorkspaceChrome: WorkspaceChrome = {
  historyOpen: false,
  historyWidth: 240,
  agentsOpen: true,
  agentsWidth: 320,
  rightOpen: true,
  rightWidth: 288,
  rightView: "files",
  panelOpen: false,
  panelHeight: 240,
  panelView: "problems",
};

/**
 * First-open sidebar defaults for a project with no saved layout yet.
 * - Below 768px (phone): both sidebars start closed so the editor is visible.
 * - Below 1280px (compact laptop/tablet): Agents starts closed to leave room for editor + PDF.
 * - Desktop (>= 1280px): Agents opens only when the user's plan includes it.
 */
export function initialWorkspaceChrome({
  assistantAvailable,
  width,
}: {
  assistantAvailable: boolean;
  width: number;
}): WorkspaceChrome {
  if (width < 768)
    return {
      ...defaultWorkspaceChrome,
      agentsOpen: false,
      rightOpen: false,
    };
  if (width < 1280)
    return {
      ...defaultWorkspaceChrome,
      agentsOpen: false,
      rightOpen: true,
    };
  return {
    ...defaultWorkspaceChrome,
    agentsOpen: assistantAvailable,
    rightOpen: true,
  };
}

export const workspaceLayoutKey = (userId: string, projectId: string) =>
  `texfolia.workspace.layout.v1:${userId}:${projectId}`;

export function readWorkspaceLayout(
  raw: string | null,
  fallback: WorkspaceChrome = defaultWorkspaceChrome,
): {
  chrome: WorkspaceChrome;
  dock: unknown;
} {
  try {
    const value = v.parse(
      v.object({ chrome: chromeSchema, dock: v.optional(v.unknown()) }),
      JSON.parse(raw ?? "null"),
    );
    return { chrome: value.chrome, dock: value.dock };
  } catch {
    return { chrome: fallback, dock: undefined };
  }
}

export function writeWorkspaceLayout(
  key: string,
  chrome: WorkspaceChrome,
  dock: DockLayout | undefined,
) {
  try {
    localStorage.setItem(key, JSON.stringify({ chrome, dock }));
  } catch {
    /* The workspace remains usable when browser storage is full or disabled. */
  }
}

/** Whether a dock component edits text, rather than previewing something. */
export function isEditorComponent(component: string) {
  return component === "editor" || component === "scratchpad";
}

const dockNodeSchema: v.GenericSchema<DockNode> = v.lazy(() =>
  v.variant("type", [
    v.object({
      type: v.literal("group"),
      id: v.string(),
      tabs: v.array(v.string()),
      activeTab: v.nullable(v.string()),
    }),
    v.object({
      type: v.literal("split"),
      id: v.string(),
      orientation: v.picklist(["horizontal", "vertical"]),
      children: v.array(dockNodeSchema),
      sizes: v.array(v.number()),
    }),
  ]),
);

const workspaceDockPanelSchema = v.object({
  id: v.string(),
  component: v.picklist(["editor", "generated", "markdown", "scratchpad"]),
  title: v.optional(v.string()),
  params: v.optional(v.record(v.string(), v.unknown())),
});

const workspaceDockLayoutSchema = v.object({
  version: v.literal(1),
  root: v.nullable(dockNodeSchema),
  panels: v.record(v.string(), workspaceDockPanelSchema),
  activeGroupId: v.nullable(v.string()),
  activePanelId: v.nullable(v.string()),
});

export function parseWorkspaceDock(
  raw: unknown,
  nodes: { id: string; kind: string; name: string }[],
  dropPanel?: (id: string, component: string) => boolean,
): DockLayout | null {
  const parsed = v.safeParse(workspaceDockLayoutSchema, raw);
  if (!parsed.success) return null;
  const value = parsed.output;
  const panels: Record<string, DockPanel> = {};

  for (const [key, panel] of Object.entries(value.panels)) {
    if (key !== panel.id) return null;
    if (dropPanel?.(panel.id, panel.component)) continue;

    if (panel.component === "editor") {
      const node = nodes.find(
        (item) => item.id === panel.id && item.kind !== "folder",
      );
      if (!node) return null;
      panels[panel.id] = {
        id: panel.id,
        component: "editor",
        title: node.name,
        params: { node, preview: panel.params?.preview === true },
      };
    } else if (panel.component === "generated") {
      if (
        typeof panel.params?.path !== "string" ||
        panel.id !== `out:${panel.params.path}`
      ) {
        return null;
      }
      panels[panel.id] = {
        id: panel.id,
        component: "generated",
        title: panel.title ?? panel.params.path,
        params: {
          path: panel.params.path,
          preview: panel.params.preview === true,
        },
      };
    } else if (panel.component === "markdown") {
      const isScratchpad = panel.id === `markdown:${scratchpadId}`;
      const sourceNode = isScratchpad
        ? undefined
        : nodes.find(
            (item) =>
              item.id === panel.id.slice("markdown:".length) &&
              item.kind === "text" &&
              hasSourcePreview(item.name),
          );
      if (
        !isScratchpad &&
        (!panel.id.startsWith("markdown:") || !sourceNode)
      ) {
        return null;
      }
      panels[panel.id] = {
        id: panel.id,
        component: "markdown",
        title: isScratchpad
          ? "Preview Scratchpad"
          : `Preview ${sourceNode!.name}`,
        params: { source: "" },
      };
    } else if (panel.component === "scratchpad") {
      if (panel.id !== scratchpadId) return null;
      panels[panel.id] = {
        id: panel.id,
        component: "scratchpad",
        title: "Scratchpad",
        params: {},
      };
    }
  }

  const normalized = normalizeDockLayout({
    version: 1,
    root: value.root,
    panels,
    activeGroupId: value.activeGroupId,
    activePanelId: value.activePanelId,
  });
  return normalized.root ? normalized : null;
}

export function restoreWorkspaceDock(
  dock: Pick<DockController, "restoreLayout" | "clear">,
  raw: unknown,
  nodes: { id: string; kind: string; name: string }[],
  dropPanel?: (id: string, component: string) => boolean,
) {
  const layout = parseWorkspaceDock(raw, nodes, dropPanel);
  if (!layout) return false;
  try {
    dock.restoreLayout(layout);
    return true;
  } catch {
    dock.clear();
    return false;
  }
}
