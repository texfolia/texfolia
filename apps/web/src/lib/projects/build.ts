import { loadSyncTex } from "#lib/editor/latex/synctex.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

import { pdfPathOf, type ProjectWorkspaceState } from "./workspace-state.ts";
import { compileSources } from "./workspace.functions.ts";

/**
 * Waits until the server has every edit made here, so that what follows, such as
 * a build or a Git operation, includes them. Overlapping calls share one wait.
 */
export function saveProject(workspace: ProjectWorkspaceState) {
  if (!workspace.pendingSave) {
    workspace.update({ saving: true });
    workspace.pendingSave = flushSessions(workspace).finally(() => {
      workspace.pendingSave = null;
      workspace.update({ saving: false });
    });
  }
  return workspace.pendingSave;
}

async function flushSessions(workspace: ProjectWorkspaceState) {
  try {
    await Promise.all(
      [...workspace.sessions].map((session) => session.flush()),
    );
    workspace.update({ statusText: "Saved" });
    return true;
  } catch (cause) {
    workspace.update({ statusText: requestErrorMessage(cause, "Save failed") });
    return false;
  }
}

/** Compiles the live project, including the edits just made here. */
export async function compileProject(workspace: ProjectWorkspaceState) {
  if (workspace.state.compiling) return;
  workspace.update({ compiling: true });
  try {
    if (!(await saveProject(workspace))) return;
    const { projectId } = workspace;
    workspace.editedSinceBuild = false;
    let build = await compileSources({
      data: { projectId, fast: workspace.settings.compile.fastPreview },
    });
    if (showBuild(workspace, build) && build.needsConvergence) {
      build = await compileSources({
        data: {
          projectId,
          fast: false,
          expectedSourceRevision: build.sourceRevision,
        },
      });
      showBuild(workspace, build);
    }
  } catch (cause) {
    workspace.update({
      statusText: requestErrorMessage(cause, "Compile failed"),
    });
  } finally {
    workspace.update({ compiling: false });
  }
}

function showBuild(
  workspace: ProjectWorkspaceState,
  build: Awaited<ReturnType<typeof compileSources>>,
) {
  if (build.status === "failed") {
    workspace.update({ statusText: build.error ?? "Compile failed" });
    workspace.openBottomPanel("output");
    return false;
  }
  workspace.update({
    statusText: build.stale
      ? "Compiled. Newer edits are not in this PDF."
      : "Compilation complete.",
  });
  workspace.openOutput(pdfPathOf(workspace.project));
  // A second pass only helps while it would read the same sources.
  return !build.stale;
}

/** Compiles once editing pauses for the configured time. Each edit restarts the wait. */
export function compileWhenIdle(workspace: ProjectWorkspaceState) {
  clearTimeout(workspace.idleCompile);
  const seconds = workspace.settings.compile.afterIdle;
  if (!seconds || !workspace.project.canWrite) return;
  workspace.idleCompile = setTimeout(() => {
    if (workspace.state.compiling || workspace.state.saving)
      compileWhenIdle(workspace);
    else if (workspace.editedSinceBuild) void compileProject(workspace);
  }, seconds * 1000);
}

/** Reads the shown build's SyncTeX data once. It may have none that is usable. */
function previewSyncTex(workspace: ProjectWorkspaceState) {
  const url = workspace.project.builds.preview?.synctexUrl;
  if (!url) return;
  if (workspace.synctex?.url !== url)
    workspace.synctex = { url, map: readSyncTex(workspace, url) };
  return workspace.synctex.map;
}

async function readSyncTex(workspace: ProjectWorkspaceState, url: string) {
  try {
    const response = await fetch(url);
    if (response.ok)
      return await loadSyncTex(
        response,
        workspace.project.nodes.flatMap(({ kind, path }) =>
          kind === "folder" ? [] : [path],
        ),
      );
  } catch {
    // The next click tries again.
  }
  if (workspace.synctex?.url === url) workspace.synctex = null;
}

export async function showSourceInPdf(
  workspace: ProjectWorkspaceState,
  path: string,
  line: number,
) {
  const synctex = await previewSyncTex(workspace);
  const hit = synctex?.forward(path, line)[0];
  if (!hit) return;
  workspace.update({ synctexTarget: hit, mobilePage: "pdf" });
  workspace.openOutput(pdfPathOf(workspace.project));
}

export async function showPdfInSource(
  workspace: ProjectWorkspaceState,
  page: number,
  x: number,
  y: number,
) {
  const synctex = await previewSyncTex(workspace);
  const hit = synctex?.inverse(page, x, y, { maxDistance: 24 });
  if (hit?.path && hit.line) workspace.revealSource(hit.path, hit.line);
}
