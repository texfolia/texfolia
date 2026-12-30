import { fileProfile } from "#lib/editor/file-profile.ts";

import { PdfViewer } from "./pdf-viewer.tsx";

export function FilePreview({
  path,
  url,
  content,
}: {
  path: string;
  url: string;
  /** The text of a file that can be edited here. */
  content?: string;
}) {
  const name = path.split("/").at(-1);
  const { preview } = fileProfile(path);

  if (preview === "pdf")
    return <PdfViewer url={url} downloadName={name ?? "output.pdf"} />;

  if (preview === "image")
    return (
      <div className="bg-sidebar flex h-full min-h-0 flex-col items-center justify-center overflow-auto overscroll-none p-4">
        <img
          src={
            path.endsWith(".svg") && content
              ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`
              : url
          }
          alt={path}
          className="max-h-full max-w-full object-contain"
        />
        <a
          href={url}
          download={name}
          className="text-primary mt-3 text-xs underline"
        >
          Download {path}
        </a>
      </div>
    );

  if (content !== undefined)
    return (
      <div className="bg-background h-full overflow-auto overscroll-none p-4">
        <pre
          className={
            preview === "markdown"
              ? "prose max-w-none p-2 font-sans text-sm whitespace-pre-wrap"
              : "font-mono text-xs whitespace-pre-wrap select-text"
          }
        >
          {content}
        </pre>
      </div>
    );

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-xs">
      <p className="text-muted-foreground">Binary file: {path}</p>
      <a href={url} download={name} className="text-primary underline">
        Download {path}
      </a>
    </div>
  );
}
