import { useQueryClient } from "@tanstack/react-query";

import { preloadVisualEditor } from "#lib/components/editor/editor.tsx";
import { showPdfInSource } from "#lib/projects/build.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import { PdfViewer } from "./pdf-viewer.tsx";

export function ProjectPdfPanel({ path }: { path: string }) {
  const workspace = useWorkspace();
  const queryClient = useQueryClient();
  const url = useProject((project) => project.builds.preview?.pdfUrl ?? null);
  const target = useWorkspaceState(({ synctexTarget }) => synctexTarget);
  return (
    <PdfViewer
      url={url}
      downloadName={path.split("/").at(-1) ?? "output.pdf"}
      target={target}
      // Visual mode takes the most code, so it waits until the PDF is here.
      onOpen={() => preloadVisualEditor(queryClient)}
      onLocate={(page, x, y) => void showPdfInSource(workspace, page, x, y)}
    />
  );
}
