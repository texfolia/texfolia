import { useSelector } from "@tanstack/react-store";
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useLayoutEffect,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { PanelToolsHost } from "#components/ui/dock/dock.tsx";
import { isSidebarTool, sidebarFor } from "#lib/projects/sidebar-layout.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import { ProjectEditor } from "./file-editor.tsx";
import { FilePreview } from "./file-preview.tsx";
import { ProjectPdfPanel } from "./pdf-panel.tsx";
import { ProjectDiffPanel, ProjectToolPanel } from "./tool-panel.tsx";

type Slot = { body: HTMLElement; tools: HTMLElement | null };
const Slots = createContext<((id: string, slot: Slot | null) => void) | null>(
  null,
);

export function WorkspacePanels({ children }: { children: ReactNode }) {
  const workspace = useWorkspace();
  const [slots, setSlots] = useState(() => new Map<string, Slot | null>());
  const register = useCallback(
    (id: string, slot: Slot | null) => {
      const keep =
        isSidebarTool(id) && sidebarFor(workspace.state.sidebars, id);
      setSlots((current) => {
        const next = new Map(current);
        if (slot || keep) next.set(id, slot);
        else next.delete(id);
        return next;
      });
    },
    [workspace],
  );
  return (
    <Slots value={register}>
      {children}
      {Array.from(slots, ([id, slot]) => (
        <MountedPanel key={id} id={id} slot={slot} />
      ))}
    </Slots>
  );
}

export function PanelSlot({ id }: { id: string }) {
  const register = use(Slots)!;
  const tools = use(PanelToolsHost) ?? null;
  const attach = useCallback(
    (body: HTMLDivElement | null) => {
      if (!body) return;
      register(id, { body, tools });
      return () => register(id, null);
    },
    [register, id, tools],
  );
  return <div className="h-full min-h-0" ref={attach} />;
}

function MountedPanel({ id, slot }: { id: string; slot: Slot | null }) {
  // Changing the portal container remounts the editor and discards its undo history.
  const [host] = useState(() => document.createElement("div"));
  const body = slot?.body;
  useLayoutEffect(() => {
    if (!body) return;
    host.className = "h-full min-h-0";
    body.appendChild(host);
    return () => {
      host.remove();
    };
  }, [host, body]);
  return (
    <PanelToolsHost value={slot?.tools ?? null}>
      {createPortal(
        isSidebarTool(id) ? (
          <ProjectToolPanel id={id} />
        ) : (
          <DocumentPanel id={id} />
        ),
        host,
      )}
    </PanelToolsHost>
  );
}

function DocumentPanel({ id }: { id: string }) {
  const panel = useWorkspaceState((state) => state.layout.panels[id]);
  if (!panel) return null;
  const { component, title, params } = panel;
  if (component === "generated")
    return <ProjectPdfPanel path={String(params?.path ?? title)} />;
  if (component === "preview")
    return <SourcePreview nodeId={id.replace(/^preview:/, "")} />;
  if (component === "diff")
    return <ProjectDiffPanel path={String(params?.path ?? "")} />;
  if (component === "editor") return <ProjectEditor nodeId={id} />;
  return null;
}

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
