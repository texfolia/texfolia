import { useQuery } from "@tanstack/react-query";

import { Loading } from "#components/loading.tsx";
import { fileProfile } from "#lib/editor/file-profile.ts";
import { useProject } from "#lib/projects/workspace-context.ts";
import { outputUrlOf, pdfPathOf } from "#lib/projects/workspace-state.ts";

import { FilePreview } from "./file-preview.tsx";
import { ProjectPdfPanel } from "./pdf-panel.tsx";

/** A file that the last build made. */
export function OutputPanel({ path }: { path: string }) {
  const isPdf = useProject((project) => pdfPathOf(project) === path);
  return isPdf ? <ProjectPdfPanel path={path} /> : <OtherOutput path={path} />;
}

function OtherOutput({ path }: { path: string }) {
  const url = useProject((project) => outputUrlOf(project, path)) ?? "";
  const made = useProject((project) =>
    Boolean(project.builds.preview?.outputs.includes(path)),
  );
  const isText = fileProfile(path).preview === "text";
  const { data: content, isError } = useQuery({
    queryKey: ["output", url],
    queryFn: async ({ signal }) => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    },
    enabled: made && isText,
    // A finished build never changes.
    staleTime: Infinity,
  });

  if (!made || isError)
    return (
      <p className="text-muted-foreground p-4 text-xs" role="alert">
        {made
          ? "Could not load this file."
          : "The last build did not make this file."}
      </p>
    );
  if (isText && content === undefined) return <Loading className="p-4" />;
  return <FilePreview path={path} url={url} content={content} />;
}
