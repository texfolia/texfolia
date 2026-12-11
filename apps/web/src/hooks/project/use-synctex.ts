import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { BuildSnapshot } from "#/lib/builds/build-schema";
import { buildFileUrl } from "#/lib/compile/shared-pdf";
import {
  syncTexArtifact,
  type SyncTexHandle,
} from "#/lib/editor/latex/synctex";
import { createSyncTexClient } from "#/lib/editor/latex/synctex-client";
import { createSyncTexWorker } from "#/lib/editor/latex/workers";

type LoadState = { url: string; status: "ready" | "failed" };

function scheduleIdle(callback: () => void) {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(callback, { timeout: 2000 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(callback, 1000);
  return () => clearTimeout(id);
}

/**
 * The SyncTeX handle for the PDF on screen, backed by a Web Worker.
 *
 * - Loads on idle or on the first jump, even while the PDF shows, so fetching
 *   and unpacking the sidecar never competes with drawing a new PDF.
 * - Keeps the handle while edits make the PDF out of date, so the first
 *   keystroke after a compile renders no PDF page or editor. Callers check
 *   `stale` when they navigate: out-of-date positions don't navigate.
 * - Survives unrelated file renames, only replacing the index when a newer
 *   build arrives.
 */
export function useSyncTex({
  projectId,
  build,
  pdfBuildId,
  paths,
}: {
  projectId: string;
  build: BuildSnapshot | null;
  pdfBuildId: string | null;
  paths: ReadonlyMap<string, string>;
}): SyncTexHandle | null {
  const [client] = useState(() => createSyncTexClient(createSyncTexWorker));
  const [loadState, setLoadState] = useState<LoadState | null>(null);
  const pathsRef = useRef(paths);
  pathsRef.current = paths;
  const activeUrlRef = useRef<string | null>(null);

  const artifact = syncTexArtifact({ build, pdfBuildId });
  const url = artifact ? buildFileUrl(projectId, artifact) : null;
  activeUrlRef.current = url;

  useEffect(() => () => client.terminate(), [client]);

  // Clear the worker's index only when a completed build for the displayed PDF
  // has no SyncTeX sidecar (e.g. missing artifact), not when edits make it stale.
  const displayedBuildHasNoSyncTex =
    Boolean(build?.artifacts?.pdf) &&
    build?.artifacts?.id === pdfBuildId &&
    !artifact;
  useEffect(() => {
    if (!displayedBuildHasNoSyncTex) return;
    client.clear();
    setLoadState(null);
  }, [client, displayedBuildHasNoSyncTex]);

  // The client shares one load per URL, so only its outcome updates state.
  const startLoad = useCallback(
    (targetUrl: string) =>
      client.load(targetUrl, pathsRef.current.values()).then((ok) => {
        const status = ok ? "ready" : "failed";
        if (activeUrlRef.current === targetUrl)
          setLoadState((previous) =>
            previous?.url === targetUrl && previous.status === status
              ? previous
              : { url: targetUrl, status },
          );
        return ok;
      }),
    [client],
  );

  // Load once the browser is idle. Never evict or re-fetch on edits or
  // unrelated renames.
  const settled = loadState?.url === url;
  useEffect(() => {
    if (!url || settled) return;
    return scheduleIdle(() => {
      void startLoad(url);
    });
  }, [url, settled, startLoad]);

  const ready = Boolean(
    url && loadState?.url === url && loadState.status === "ready",
  );
  const failed = Boolean(
    url && loadState?.url === url && loadState.status === "failed",
  );

  return useMemo<SyncTexHandle | null>(() => {
    if (!url || failed) return null;
    return {
      key: url,
      ready,
      prefetch() {
        void startLoad(url);
      },
      async forward(path: string, line: number) {
        if (!(await startLoad(url))) return null;
        return client.forward(url, pathsRef.current.values(), path, line);
      },
      async inverse(page: number, x: number, y: number) {
        if (!(await startLoad(url))) return null;
        return client.inverse(url, pathsRef.current.values(), page, x, y);
      },
    };
  }, [url, failed, ready, startLoad, client]);
}
