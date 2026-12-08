import type { BuildSnapshot } from "@texfolia/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { buildFileUrl } from "#/lib/compile/shared-pdf";
import {
  syncTexArtifact,
  type SyncTexHandle,
} from "#/lib/editor/latex/synctex";
import { createSyncTexClient } from "#/lib/editor/latex/synctex-client";
import { createSyncTexWorker } from "#/lib/editor/latex/workers";

type LoadState = {
  url: string;
  status: "loading" | "ready" | "failed";
};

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
 * - Loads lazily on idle or first jump when the PDF tab is not open; loads
 *   immediately when the PDF tab is open.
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
  pdfOpen,
}: {
  projectId: string;
  build: BuildSnapshot | null;
  pdfBuildId: string | null;
  paths: ReadonlyMap<string, string>;
  pdfOpen: boolean;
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

  const startLoad = useCallback(
    (targetUrl: string) => {
      setLoadState((previous) =>
        previous?.url === targetUrl &&
        (previous.status === "ready" || previous.status === "failed")
          ? previous
          : { url: targetUrl, status: "loading" },
      );
      return client.load(targetUrl, pathsRef.current.values()).then((ok) => {
        if (activeUrlRef.current === targetUrl) {
          setLoadState({ url: targetUrl, status: ok ? "ready" : "failed" });
        }
        return ok;
      });
    },
    [client],
  );

  // Trigger loading immediately when the PDF tab is open, or lazily on idle
  // when it is not. Never evict or re-fetch on edits or unrelated renames.
  useEffect(() => {
    if (!url) return;
    if (
      loadState?.url === url &&
      (loadState.status === "ready" || loadState.status === "failed")
    ) {
      return;
    }
    if (pdfOpen) {
      void startLoad(url);
      return;
    }
    return scheduleIdle(() => {
      void startLoad(url);
    });
  }, [url, pdfOpen, loadState, startLoad]);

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
