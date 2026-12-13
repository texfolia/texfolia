import type { DockviewApi, SerializedDockview } from "dockview";
import * as v from "valibot";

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
  dock: SerializedDockview | undefined,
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

export function restoreWorkspaceDock(
  dock: DockviewApi,
  raw: unknown,
  nodes: { id: string; kind: string; name: string }[],
  dropPanel?: (id: string, component: string) => boolean,
) {
  const parsed = v.safeParse(
    v.looseObject({
      grid: v.looseObject({
        root: v.unknown(),
        height: v.number(),
        width: v.number(),
        orientation: v.string(),
      }),
      panels: v.record(
        v.string(),
        v.looseObject({
          id: v.string(),
          contentComponent: v.picklist([
            "editor",
            "generated",
            "markdown",
            "scratchpad",
          ]),
          params: v.optional(v.record(v.string(), v.unknown())),
        }),
      ),
    }),
    raw,
  );
  if (!parsed.success) return false;
  const value = parsed.output;
  const dropped = new Set<string>();
  for (const panel of Object.values(value.panels)) {
    if (dropPanel?.(panel.id, panel.contentComponent)) {
      dropped.add(panel.id);
      continue;
    }
    if (panel.contentComponent === "editor") {
      const node = nodes.find(
        (node) => node.id === panel.id && node.kind !== "folder",
      );
      if (!node) return false;
      panel.params = { node, preview: panel.params?.preview === true };
      // Layouts saved before editors used the default renderer kept every
      // editor tab rendered.
      delete panel.renderer;
    }
    if (panel.contentComponent === "generated") {
      if (
        typeof panel.params?.path !== "string" ||
        panel.id !== `out:${panel.params.path}`
      )
        return false;
      panel.params = {
        path: panel.params.path,
        preview: panel.params.preview === true,
      };
    }
    if (panel.contentComponent === "markdown") {
      if (
        panel.id !== `markdown:${scratchpadId}` &&
        (!panel.id.startsWith("markdown:") ||
          !nodes.some(
            (node) =>
              node.id === panel.id.slice(9) &&
              node.kind === "text" &&
              hasSourcePreview(node.name),
          ))
      )
        return false;
      panel.params = { source: "" };
    }
    if (panel.contentComponent === "scratchpad") {
      if (panel.id !== scratchpadId) return false;
      panel.params = {};
    }
  }
  try {
    // Restore the grid intact and let Dockview collapse groups that lose tabs.
    const panels = Object.fromEntries(
      Object.entries(value.panels).map(([key, panel]) => [
        key,
        dropped.has(panel.id)
          ? { ...panel, contentComponent: "unavailable", params: {} }
          : panel,
      ]),
    );
    // Dockview owns and validates the opaque grid format; panel inputs above belong to us.
    dock.fromJSON({ ...value, panels } as SerializedDockview);
    for (const id of dropped) dock.getPanel(id)?.api.close();
    return true;
  } catch {
    dock.clear();
    return false;
  }
}
