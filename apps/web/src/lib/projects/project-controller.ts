import { invalidateAll } from "$app/navigation";

import type { ReviewItem } from "#lib/components/project/review-panel.svelte";
import {
  loadSyncTex,
  pdfToSource,
  sourceToPdf,
} from "#lib/editor/latex/synctex.ts";
import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

export interface SaveResult {
  ok: boolean;
  savedCount: number;
  error?: string;
}

/**
 * Coordinates save, compile, SyncTeX, and review/suggestion server mutations
 * for a project workspace.
 *
 * Guarantees:
 * - Never reports "Saved" after a failed write.
 * - Serializes overlapping saves so `compileProject()` never runs against an
 *   uncommitted revision.
 * - Preserves the last succeeded PDF (`workspace.previewBuild`) when a save or
 *   compile fails.
 * - Accepts typed suggestions via the server's checked write (`?/acceptSuggestion`)
 *   so suggestions are only marked accepted after the write succeeds.
 */
export function createProjectController(
  workspace: ProjectWorkspaceState,
  opts: {
    getFastPreview: () => boolean;
  },
) {
  let activeSavePromise: Promise<SaveResult> | null = null;

  async function saveAllDirty(): Promise<SaveResult> {
    if (!workspace.canWrite) return { ok: true, savedCount: 0 };
    if (activeSavePromise) return activeSavePromise;

    const dirtyIds = Object.entries(workspace.dirtyIds)
      .filter(([, dirty]) => dirty)
      .map(([id]) => id);
    if (dirtyIds.length === 0) return { ok: true, savedCount: 0 };

    const run = (async (): Promise<SaveResult> => {
      workspace.saving = true;
      workspace.statusText = "Saving…";
      let savedCount = 0;
      let firstError: string | undefined;

      try {
        for (const nodeId of dirtyIds) {
          const text = workspace.contents[nodeId] ?? "";
          const res = await fetch(
            `/api/sources/${workspace.projectId}/${nodeId}`,
            {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                content: text,
                expectedObjectKey: workspace.revisions[nodeId],
              }),
            },
          );
          if (!res.ok) {
            const payload = (await res.json().catch(() => null)) as {
              message?: string;
              error?: string;
            } | null;
            firstError ??=
              payload?.message ??
              payload?.error ??
              `Save failed (HTTP ${res.status})`;
            continue;
          }
          const saved = (await res.json()) as { objectKey: string };
          workspace.revisions = {
            ...workspace.revisions,
            [nodeId]: saved.objectKey,
          };
          savedCount++;
          if (workspace.contents[nodeId] === text) {
            workspace.dirtyIds = { ...workspace.dirtyIds, [nodeId]: false };
          }
        }

        if (firstError) {
          workspace.statusText = firstError;
          return { ok: false, savedCount, error: firstError };
        }
        workspace.statusText = "Saved";
        return { ok: true, savedCount };
      } catch (err) {
        const message = err instanceof Error ? err.message : "Save failed";
        workspace.statusText = "Save failed";
        return { ok: false, savedCount, error: message };
      } finally {
        workspace.saving = false;
        activeSavePromise = null;
      }
    })();

    activeSavePromise = run;
    return run;
  }

  async function compileProject(): Promise<boolean> {
    if (workspace.compiling) return false;

    workspace.compiling = true;
    try {
      const saveResult = await saveAllDirty();
      if (!saveResult.ok) return false;
      if (Object.values(workspace.dirtyIds).some(Boolean)) {
        workspace.statusText = "New edits are waiting to be saved";
        return false;
      }

      const options = {
        engine: workspace.engine,
        mainFile: workspace.mainFile,
      };
      const result = await runCompile(options, opts.getFastPreview());
      if (result.needsConvergence && result.sourceRevision) {
        return (await runCompile(options, false, result.sourceRevision)).ok;
      }
      return result.ok;
    } finally {
      workspace.compiling = false;
    }
  }

  async function runCompile(
    options: Pick<ProjectWorkspaceState, "engine" | "mainFile">,
    fast: boolean,
    expectedSourceRevision?: string,
  ): Promise<{
    ok: boolean;
    needsConvergence?: boolean;
    sourceRevision?: string;
  }> {
    const requestedContents = Object.entries(workspace.contents);
    workspace.statusText = "Compiling…";
    try {
      const res = await fetch(`/api/compile/${workspace.projectId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...options,
          fast,
          expectedSourceRevision,
        }),
      });
      const result = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        jobId?: string;
        status?: string;
        needsConvergence?: boolean;
        stale?: boolean;
        sourceRevision?: string;
        durationMs?: number | null;
        log?: string | null;
        job?: {
          id: string;
          status: string;
          engine?: string;
          exitCode?: number | null;
          durationMs?: number | null;
          log?: string | null;
          createdAt?: string;
        };
      };

      const job =
        result.job ??
        (result.jobId
          ? {
              id: result.jobId,
              status: result.status ?? "failed",
              engine: workspace.engine,
              durationMs: result.durationMs ?? null,
              log: result.log ?? null,
              createdAt: new Date().toISOString(),
            }
          : null);

      if (res.ok && job) {
        const pdfName = options.mainFile.replace(/\.tex$/i, ".pdf");
        const stale =
          Boolean(result.stale) ||
          requestedContents.some(
            ([id, text]) => workspace.contents[id] !== text,
          ) ||
          Object.values(workspace.dirtyIds).some(Boolean) ||
          options.mainFile !== workspace.mainFile ||
          options.engine !== workspace.engine;
        const build = {
          id: job.id,
          stale,
          status: job.status,
          engine: job.engine ?? workspace.engine,
          exitCode: job.exitCode,
          durationMs: job.durationMs,
          log: job.log,
          pdfPath: job.status === "succeeded" ? pdfName : null,
          artifacts: job.status === "succeeded" ? [{ path: pdfName }] : [],
          createdAt: job.createdAt ?? new Date().toISOString(),
        };
        workspace.builds = [build, ...workspace.builds];
        if (stale) {
          workspace.statusText =
            "Sources changed during compilation. Compile again for the latest PDF.";
          return { ok: false };
        }
        workspace.activeBuildId = build.id;
        if (job.status === "succeeded") {
          workspace.statusText = "Compilation complete.";
          workspace.openOutput(pdfName, false);
          return {
            ok: true,
            needsConvergence: fast && result.needsConvergence,
            sourceRevision: result.sourceRevision,
          };
        }
        workspace.statusText = result.error || "Compile failed";
        workspace.openBottomPanel("output");
        return { ok: false };
      }

      workspace.statusText = result.error || result.message || "Compile failed";
      workspace.openBottomPanel("output");
      return { ok: false };
    } catch {
      workspace.statusText = "Compile failed";
      return { ok: false };
    }
  }

  async function locateSourceInPdf(path: string, line: number) {
    const build = workspace.previewBuild;
    if (!build) return;
    try {
      const res = await fetch(
        `/api/synctex/${workspace.projectId}/${build.id}`,
      );
      if (!res.ok) return;
      const projectPaths = workspace.nodes
        .filter((n) => n.kind !== "folder")
        .map((n) => n.path);
      const st = await loadSyncTex(res, projectPaths);
      const hit = sourceToPdf(st, path, line);
      if (hit) {
        workspace.synctexTarget = {
          page: hit.page,
          x: hit.x,
          y: hit.y,
          width: hit.width,
          height: hit.height,
        };
        const pdfName = workspace.mainFile.replace(/\.tex$/i, ".pdf");
        workspace.openOutput(pdfName, false);
      }
    } catch {
      // SyncTeX artifact may be absent for builds without SyncTeX
    }
  }

  async function locatePdfInSource(page: number, x: number, y: number) {
    const build = workspace.previewBuild;
    if (!build) return;
    try {
      const res = await fetch(
        `/api/synctex/${workspace.projectId}/${build.id}`,
      );
      if (!res.ok) return;
      const projectPaths = workspace.nodes
        .filter((n) => n.kind !== "folder")
        .map((n) => n.path);
      const st = await loadSyncTex(res, projectPaths);
      const hit = pdfToSource(st, page, x, y);
      if (hit?.path && hit.line) {
        const match = workspace.nodes.find(
          (n) => n.path === hit.path || hit.path.endsWith(`/${n.path}`),
        );
        if (match) workspace.revealSource(match.path, hit.line);
      }
    } catch {
      // SyncTeX artifact may be absent for builds without SyncTeX
    }
  }

  async function postFormAction(
    action: string,
    fields: Record<string, string>,
  ): Promise<void> {
    await postFormActionResult(action, fields);
  }

  async function postFormActionResult(
    action: string,
    fields: Record<string, string>,
  ): Promise<{ ok: boolean; data?: Record<string, unknown> }> {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    const res = await fetch(`?/${action}`, { method: "POST", body });
    const payload = (await res.json().catch(() => null)) as {
      type?: string;
      data?: Record<string, unknown>;
    } | null;
    await invalidateAll();
    const ok =
      res.ok && payload?.type !== "failure" && payload?.type !== "error";
    return { ok, data: payload?.data };
  }

  async function createReview(payload: {
    nodeId: string;
    kind: "comment" | "suggestion";
    startLine: number;
    endLine: number;
    quote: string;
    fromOffset: number;
    toOffset: number;
    replacement?: string;
    body: string;
  }) {
    const offsets = {
      fromOffset: String(payload.fromOffset),
      toOffset: String(payload.toOffset),
    };
    if (payload.kind === "suggestion") {
      await postFormAction("addSuggestion", {
        nodeId: payload.nodeId,
        startLine: String(payload.startLine),
        endLine: String(payload.endLine),
        quote: payload.quote,
        ...offsets,
        suggestedText: payload.replacement ?? "",
        body: payload.body,
      });
      return;
    }

    await postFormAction("addComment", {
      nodeId: payload.nodeId,
      startLine: String(payload.startLine),
      endLine: String(payload.endLine),
      quote: payload.quote,
      ...offsets,
      body: payload.body,
    });
  }

  async function acceptSuggestion(item: ReviewItem) {
    // Ensure any local edits to the target file are committed first so the
    // server's checked write evaluates against the latest content.
    if (workspace.dirtyIds[item.nodeId]) {
      const saved = await saveAllDirty();
      if (!saved.ok) {
        workspace.statusText =
          saved.error || "Save failed — cannot apply suggestion";
        return;
      }
    }

    const res = await postFormActionResult("acceptSuggestion", {
      threadId: item.id,
    });
    if (!res.ok) {
      workspace.statusText = "Could not apply suggestion (text changed)";
      return;
    }

    // Refresh the target file's content from server so local editor state matches.
    const srcRes = await fetch(
      `/api/sources/${workspace.projectId}/${item.nodeId}`,
    );
    if (srcRes.ok) {
      const d = (await srcRes.json()) as {
        content?: string;
        objectKey: string | null;
      };
      if (typeof d.content === "string" && !workspace.dirtyIds[item.nodeId]) {
        workspace.contents = {
          ...workspace.contents,
          [item.nodeId]: d.content,
        };
        workspace.revisions = {
          ...workspace.revisions,
          [item.nodeId]: d.objectKey,
        };
        workspace.dirtyIds = { ...workspace.dirtyIds, [item.nodeId]: false };
      }
    }
    workspace.statusText = "Suggestion applied";
  }

  return {
    saveAllDirty,
    compileProject,
    locateSourceInPdf,
    locatePdfInSource,
    postFormAction,
    createReview,
    acceptSuggestion,
  };
}
