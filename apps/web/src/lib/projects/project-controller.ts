import { invalidate } from "$app/navigation";

import type { ReviewItem } from "#lib/components/project/review-panel.svelte";
import { loadSyncTex } from "#lib/editor/latex/synctex.ts";
import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";
import { createAnchor } from "#lib/review/anchor.ts";
import { projectReviews, updateReview } from "#lib/review/reviews.remote.ts";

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
 * - Accepts typed suggestions via the server's checked write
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

  async function readPreviewSyncTex() {
    const build = workspace.previewBuild;
    if (!build) return;
    const response = await fetch(
      `/api/synctex/${workspace.projectId}/${build.id}`,
    );
    if (!response.ok) return;
    const paths = workspace.nodes
      .filter((node) => node.kind !== "folder")
      .map((node) => node.path);
    return loadSyncTex(response, paths);
  }

  async function locateSourceInPdf(path: string, line: number) {
    try {
      const synctex = await readPreviewSyncTex();
      const hit = synctex?.forward(path, line)[0];
      if (!hit) return;
      workspace.synctexTarget = {
        page: hit.page,
        x: hit.x,
        y: hit.y,
        width: hit.width,
        height: hit.height,
      };
      workspace.openOutput(
        workspace.mainFile.replace(/\.tex$/i, ".pdf"),
        false,
      );
    } catch {
      // A build may have no usable SyncTeX data.
    }
  }

  async function locatePdfInSource(page: number, x: number, y: number) {
    try {
      const synctex = await readPreviewSyncTex();
      const hit = synctex?.inverse(page, x, y, { maxDistance: 24 });
      if (hit?.path && hit.line) workspace.revealSource(hit.path, hit.line);
    } catch {
      // A build may have no usable SyncTeX data.
    }
  }

  async function changeReview(operation: Parameters<typeof updateReview>[0]) {
    const result = await updateReview(operation).updates(
      projectReviews(operation.projectId),
    );
    if (!result.ok) workspace.statusText = result.error;
    else if (result.action === "accept") await invalidate("app:workspace");
    return result;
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
    const text = workspace.contents[payload.nodeId];
    const anchor =
      text === undefined
        ? undefined
        : createAnchor(text, payload.fromOffset, payload.toOffset);
    const fields = {
      nodeId: payload.nodeId,
      projectId: workspace.projectId,
      fromOffset: payload.fromOffset,
      toOffset: payload.toOffset,
      startLine: payload.startLine,
      endLine: payload.endLine,
      quote: payload.quote,
      body: payload.body,
      ...(anchor?.quote === payload.quote
        ? {
            contextBefore: anchor.contextBefore,
            contextAfter: anchor.contextAfter,
          }
        : {}),
    };
    const result = await changeReview(
      payload.kind === "suggestion"
        ? {
            ...fields,
            action: "suggest",
            suggestedText: payload.replacement ?? "",
          }
        : { ...fields, action: "comment" },
    );
    return result.ok;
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

    const result = await changeReview({
      action: "accept",
      projectId: workspace.projectId,
      threadId: item.id,
    });
    if (!result.ok || result.action !== "accept") return;
    if (!workspace.dirtyIds[result.nodeId]) {
      workspace.contents = {
        ...workspace.contents,
        [result.nodeId]: result.updatedText,
      };
      workspace.revisions = {
        ...workspace.revisions,
        [result.nodeId]: result.objectKey,
      };
    }
    workspace.statusText = "Suggestion applied";
  }

  return {
    saveAllDirty,
    compileProject,
    locateSourceInPdf,
    locatePdfInSource,
    changeReview,
    createReview,
    acceptSuggestion,
  };
}
