import { useQuery } from "@tanstack/react-query";
import type { BuildSnapshot } from "@texfolia/contracts";

import { buildFileUrl } from "#/lib/compile/shared-pdf";
import { loadSyncTex, syncTexArtifact } from "#/lib/editor/latex/synctex";

/** The SyncTeX index for the PDF on screen, or null while there is none. */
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
  const { data } = useQuery({
    queryKey: ["synctex", url, [...paths.values()]],
    enabled: Boolean(url) && !stale,
    // A newer index replaces the old one, so keep only the one on screen.
    gcTime: 0,
    queryFn: async ({ signal }) => {
      if (!url) return null;
      try {
        const response = await fetch(url, { signal });
        if (!response.ok) return null;
        return await loadSyncTex(response, paths.values(), signal);
      } catch (error) {
        if (signal.aborted) throw error;
        // SyncTeX is optional; a missing or damaged sidecar leaves the PDF usable.
        return null;
      }
    },
  });
  return stale ? null : (data ?? null);
}
