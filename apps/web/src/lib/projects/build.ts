import { loadSyncTex } from "#lib/editor/latex/synctex.ts";
import { remoteErrorMessage } from "#lib/remote-error.ts";

import { compileSources } from "./compile.remote.ts";
import type { ProjectWorkspaceState } from "./workspace-state.svelte.ts";

/**
 * Waits until the server has every edit made here, so that what follows, such as
 * a build or a Git operation, includes them. Overlapping calls share one wait.
 */
export function saveProject(workspace: ProjectWorkspaceState) {
  workspace.pendingSave ??= flushSessions(workspace).finally(() => {
    workspace.pendingSave = null;
  });
  return workspace.pendingSave;
}

async function flushSessions(workspace: ProjectWorkspaceState) {
  try {
    await Promise.all(
      [...workspace.sessions].map((session) => session.flush()),
    );
    workspace.statusText = "Saved";
    return true;
  } catch (cause) {
    workspace.statusText = remoteErrorMessage(cause, "Save failed");
    return false;
  }
}

/** Compiles the live project, including the edits just made here. */
export async function compileProject(workspace: ProjectWorkspaceState) {
  if (workspace.compiling) return;
  workspace.compiling = true;
  try {
    if (!(await saveProject(workspace))) return;
    const { projectId } = workspace;
    workspace.editedSinceBuild = false;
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
  if (build.status === "failed") {
    workspace.statusText = build.error ?? "Compile failed";
    workspace.openBottomPanel("output");
    return false;
  }
  workspace.statusText = build.stale
    ? "Compiled. Newer edits are not in this PDF."
    : "Compilation complete.";
  workspace.openOutput(workspace.pdfPath);
  // A second pass only helps while it would read the same sources.
  return !build.stale;
}

/** Compiles once editing pauses for the configured time. Each edit restarts the wait. */
export function compileWhenIdle(workspace: ProjectWorkspaceState) {
  clearTimeout(workspace.idleCompile);
  const seconds = workspace.settings.compile.afterIdle;
  if (!seconds || !workspace.canWrite) return;
  workspace.idleCompile = setTimeout(() => {
    if (workspace.compiling || workspace.saving) compileWhenIdle(workspace);
    else if (workspace.editedSinceBuild) void compileProject(workspace);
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
