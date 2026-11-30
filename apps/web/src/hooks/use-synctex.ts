import { type BuildSnapshot } from "@texfolia/contracts";
import { useEffect, useState } from "react";

import { buildFileUrl } from "#/lib/compile";
import {
  loadSyncTex,
  type SyncTex,
  syncTexArtifact,
} from "#/lib/editor/latex/synctex";

export function useSyncTex({
  projectId,
  build,
  pdfBuildId,
  paths,
  stale,
}: {
  projectId: string;
  build: BuildSnapshot | null;
  pdfBuildId: string | null;
  paths: ReadonlyMap<string, string>;
  stale: boolean;
}) {
  const artifact = syncTexArtifact({ build, pdfBuildId });
  const url = artifact ? buildFileUrl(projectId, artifact) : null;
  const [loaded, setLoaded] = useState<{
    url: string;
    paths: ReadonlyMap<string, string>;
    index: SyncTex;
  } | null>(null);
  useEffect(() => {
    if (!url || stale) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) return;
        const index = await loadSyncTex(
          response,
          paths.values(),
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setLoaded({ url, paths, index });
      } catch {
        // SyncTeX is optional; a missing or damaged sidecar leaves the PDF usable.
      }
    })();
    return () => controller.abort();
  }, [url, paths, stale]);
  return !stale && loaded?.url === url && loaded.paths === paths
    ? loaded.index
    : null;
}
