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

import { isToolPanelId } from "#lib/projects/dock-layout.ts";
import { isSidebarTool } from "#lib/projects/sidebar-layout.ts";
import {
  useMissingTexts,
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import { ProjectEditor } from "./file-editor.tsx";
import { FilePreview } from "./file-preview.tsx";
import { OutputPanel } from "./output-panel.tsx";
import { ProjectDiffPanel, ProjectToolPanel } from "./tool-panel.tsx";

const Slots = createContext<
  ((id: string, slot: HTMLElement | null) => void) | null
>(null);

export function WorkspacePanels({ children }: { children: ReactNode }) {
  const [slots, setSlots] = useState(
    () => new Map<string, HTMLElement | null>(),
  );
  const register = useCallback(
    (id: string, slot: HTMLElement | null) =>
      setSlots((current) => {
        const next = new Map(current);
        // A hidden sidebar panel keeps its state for when it shows again.
        if (slot || isSidebarTool(id)) next.set(id, slot);
        else next.delete(id);
        return next;
      }),
    [],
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
  const attach = useCallback(
    (body: HTMLDivElement | null) => {
      if (!body) return;
      register(id, body);
      return () => register(id, null);
    },
    [register, id],
  );
  return <div className="h-full min-h-0" ref={attach} />;
}

function MountedPanel({ id, slot }: { id: string; slot: HTMLElement | null }) {
  // Changing the portal container remounts the editor and discards its undo history.
  const [host] = useState(() => document.createElement("div"));
  useLayoutEffect(() => {
    if (!slot) return;
    host.className = "h-full min-h-0";
    slot.appendChild(host);
    return () => {
      host.remove();
    };
  }, [host, slot]);
  return createPortal(
    isToolPanelId(id) ? (
      <ProjectToolPanel id={id} />
    ) : (
      <DocumentPanel id={id} />
    ),
    host,
  );
}

function DocumentPanel({ id }: { id: string }) {
  const panel = useWorkspaceState((state) => state.layout.panels[id]);
  if (!panel) return null;
  const { component, title, params } = panel;
  if (component === "generated")
    return <OutputPanel path={String(params?.path ?? title)} />;
  if (component === "preview")
    return <SourcePreview nodeId={id.replace(/^preview:/, "")} />;
  if (component === "diff")
    return <ProjectDiffPanel path={String(params?.path ?? "")} />;
  if (component === "editor") return <EditorPanel nodeId={id} />;
  return null;
}

/**
 * A file's editor, which stays once it has opened. Those behind other tabs open
 * one after another, so that they do not hold up the files that show.
 */
function EditorPanel({ nodeId }: { nodeId: string }) {
  const workspace = useWorkspace();
  const [opened, setOpened] = useState(false);
  const opens = useWorkspaceState(
    (state) => opened || workspace.mayOpenEditor(nodeId, state),
  );
  if (opens && !opened) setOpened(true);
  return opens && <ProjectEditor nodeId={nodeId} />;
}

function SourcePreview({ nodeId }: { nodeId: string }) {
  const { projectId, texts } = useWorkspace();
  const nodes = useProject(({ nodes }) =>
    nodes.filter(({ id }) => id === nodeId),
  );
  const [node] = nodes;
  const content = useSelector(texts, (known) => known[nodeId]?.text);
  useMissingTexts(nodes);
  if (!node) return null;
  return (
    <FilePreview
      path={node.path}
      content={content}
      url={`/api/sources/${projectId}/${nodeId}`}
    />
  );
}
