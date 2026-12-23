import { showPdfInSource } from "#lib/projects/build.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { previewBuildOf } from "#lib/projects/workspace-state.ts";

import { PdfViewer } from "./pdf-viewer.tsx";

export function ProjectPdfPanel({ path }: { path: string }) {
  const workspace = useWorkspace();
  const url = useProject((project) => previewBuildOf(project)?.pdfUrl ?? null);
  const target = useWorkspaceState(({ synctexTarget }) => synctexTarget);
  return (
    <PdfViewer
      url={url}
      downloadName={path.split("/").at(-1) ?? "output.pdf"}
      target={target}
      onLocate={(page, x, y) => void showPdfInSource(workspace, page, x, y)}
    />
  );
}
