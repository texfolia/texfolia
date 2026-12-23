import { loadSyncTex } from "#lib/editor/latex/synctex.ts";
import { remoteErrorMessage } from "#lib/remote-error.ts";

import { compileSources } from "./compile.remote.ts";
import { saveSources } from "./sources.remote.ts";
import type { ProjectWorkspaceState } from "./workspace-state.svelte.ts";

/** Saves every edited file. Overlapping calls share one save. */
export function saveProject(workspace: ProjectWorkspaceState) {
  workspace.pendingSave ??= saveBuffers(workspace).finally(() => {
    workspace.pendingSave = null;
  });
  return workspace.pendingSave;
}

async function saveBuffers(workspace: ProjectWorkspaceState) {
  const files = Object.entries(workspace.buffers)
    .filter(([nodeId, { dirty }]) => dirty && workspace.filesById.has(nodeId))
    .map(([nodeId, { text, objectKey }]) => ({
      nodeId,
      content: text,
      objectKey,
    }));
  if (!workspace.canWrite || !files.length) return true;
  try {
    const { saved, error } = await saveSources({
      projectId: workspace.projectId,
      files,
    });
    const buffers = { ...workspace.buffers };
    for (const { nodeId, objectKey, text } of saved) {
      const current = buffers[nodeId];
      if (current)
        buffers[nodeId] = {
          text: current.text,
          objectKey,
          dirty: current.text !== text,
        };
    }
    workspace.buffers = buffers;
    workspace.statusText =
      error ??
      (workspace.hasUnsavedEdits ? "Saved. Newer edits are pending." : "Saved");
    return !error;
  } catch (cause) {
    workspace.statusText = remoteErrorMessage(cause, "Save failed");
    return false;
  }
}

/** Saves, then compiles the revision the server just stored. */
export async function compileProject(workspace: ProjectWorkspaceState) {
  if (workspace.compiling) return;
  workspace.compiling = true;
  try {
    if (!(await saveProject(workspace))) return;
    const { projectId } = workspace;
    let build = await compileSources({
      projectId,
      fast: workspace.settings.compile.fastPreview,
    });
    if (showBuild(workspace, build) && build.needsConvergence) {
      build = await compileSources({
        projectId,
        fast: false,
        expectedSourceRevision: build.sourceRevision,
      });
      showBuild(workspace, build);
    }
  } catch (cause) {
    workspace.statusText = remoteErrorMessage(cause, "Compile failed");
  } finally {
    workspace.compiling = false;
  }
}

function showBuild(
  workspace: ProjectWorkspaceState,
  build: Awaited<ReturnType<typeof compileSources>>,
) {
  if (build.stale) {
    workspace.statusText =
      "Sources changed during compilation. Compile again for the latest PDF.";
    return false;
  }
  if (build.status === "failed") {
    workspace.statusText = build.error ?? "Compile failed";
    workspace.openBottomPanel("output");
    return false;
  }
  workspace.statusText = workspace.hasUnsavedEdits
    ? "Compiled. Newer edits are not in this PDF."
    : "Compilation complete.";
  workspace.openOutput(workspace.pdfPath);
  return true;
}

/** Compiles once editing pauses for the configured time. Each edit restarts the wait. */
export function compileWhenIdle(workspace: ProjectWorkspaceState) {
  clearTimeout(workspace.idleCompile);
  const seconds = workspace.settings.compile.afterIdle;
  if (!seconds || !workspace.canWrite) return;
  workspace.idleCompile = setTimeout(() => {
    if (workspace.compiling || workspace.saving) compileWhenIdle(workspace);
    else if (workspace.hasUnsavedEdits) void compileProject(workspace);
  }, seconds * 1000);
}

async function previewSyncTex(workspace: ProjectWorkspaceState) {
  const url = workspace.previewBuild?.synctexUrl;
  const response = url && (await fetch(url));
  if (!response || !response.ok) return;
  return loadSyncTex(
    response,
    workspace.nodes.flatMap(({ kind, path }) =>
      kind === "folder" ? [] : [path],
    ),
  );
}

export async function showSourceInPdf(
  workspace: ProjectWorkspaceState,
  path: string,
  line: number,
) {
  // A build may have no usable SyncTeX data.
  const synctex = await previewSyncTex(workspace).catch(() => undefined);
  const hit = synctex?.forward(path, line)[0];
  if (!hit) return;
  workspace.synctexTarget = hit;
  workspace.mobilePage = "pdf";
  workspace.openOutput(workspace.pdfPath);
}

export async function showPdfInSource(
  workspace: ProjectWorkspaceState,
  page: number,
  x: number,
  y: number,
) {
  const synctex = await previewSyncTex(workspace).catch(() => undefined);
  const hit = synctex?.inverse(page, x, y, { maxDistance: 24 });
  if (hit?.path && hit.line) workspace.revealSource(hit.path, hit.line);
}
