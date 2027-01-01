import { useSuspenseQuery } from "@tanstack/react-query";
import { useSelector } from "@tanstack/react-store";
import { createContext, use, useEffect, useState } from "react";

import {
  activeFileId,
  type ProjectWorkspaceState,
  type WorkspaceNode,
} from "./workspace-state.ts";
import {
  type ProjectWorkspace,
  projectWorkspaceQuery,
} from "./workspace.functions.ts";

export const WorkspaceContext = createContext<ProjectWorkspaceState | null>(
  null,
);

/** The open project's workspace. Reading its state here does not subscribe to it. */
export function useWorkspace() {
  const workspace = use(WorkspaceContext);
  if (!workspace) throw new Error("There is no project open here.");
  return workspace;
}

/** Follows one part of the workspace's state. The selected value has to be stable. */
export function useWorkspaceState<Selected>(
  select: (state: ProjectWorkspaceState["state"]) => Selected,
) {
  return useSelector(useWorkspace().store, select);
}

/** Follows the project as the server has it, or one part of it. */
export function useProject(): ProjectWorkspace;
export function useProject<Selected>(
  select: (project: ProjectWorkspace) => Selected,
): Selected;
export function useProject(select?: (project: ProjectWorkspace) => unknown) {
  const { projectId } = useWorkspace();
  return useSuspenseQuery({ ...projectWorkspaceQuery(projectId), select }).data;
}

/** Reads the text of files that show here, unless it has been read before. */
export function useMissingTexts(nodes: readonly WorkspaceNode[]) {
  const workspace = useWorkspace();
  useEffect(() => {
    // The next change to the project, or reconnecting to it, tries again.
    void workspace.loadMissingTexts(nodes).catch(() => {});
  }, [workspace, nodes]);
}

/** The live document of a file, for the one editor that shows it. */
export function useDocumentSession(nodeId: string, canWrite: boolean) {
  const { documents } = useWorkspace();
  const [session, setSession] = useState(() =>
    documents.find(nodeId, canWrite),
  );
  useEffect(() => {
    setSession(documents.open(nodeId, canWrite));
    return () => documents.release(nodeId);
  }, [documents, nodeId, canWrite]);
  return session;
}

/** The file whose editor is active, unless a tool panel or a PDF is. */
export function useActiveFile() {
  const id = useWorkspaceState(activeFileId);
  return useProject(({ nodes }) => nodes.find((node) => node.id === id));
}
