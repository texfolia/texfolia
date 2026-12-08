import { IconDownload } from "@tabler/icons-react";
import { Button } from "@texfolia/ui/components/button";
import { Spinner } from "@texfolia/ui/components/spinner";
import CodeMirror from "@uiw/react-codemirror";
import type { IDockviewPanelProps } from "dockview-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";

import { buildFileUrl } from "#/lib/compile/shared-pdf";
import { editorTheme } from "#/lib/editor/themes/theme-extensions";
import { downloadFile } from "#/lib/storage/browser";
import { useTheme } from "#/lib/theme/theme-provider";
import {
  useWorkspace,
  useWorkspaceActions,
} from "#/lib/workspace/workspace-provider";

import { preloadPdfViewer } from "./pdf-preload";

const PdfViewer = lazy(preloadPdfViewer);
export function GeneratedFile({
  params,
}: IDockviewPanelProps<{ path: string }>) {
  const { projectId, reveal, ensureConverged } = useWorkspaceActions();
  const {
    build,
    stale,
    converging,
    pdf: compiledPdf,
    synctex,
    pdfJump,
  } = useWorkspace(({ build, stale, converging, pdf, synctex, pdfJump }) => ({
    build,
    stale,
    converging,
    pdf,
    synctex,
    pdfJump,
  }));
  const theme = editorTheme(useTheme((state) => state.theme));
  const file = build?.artifacts?.files.find(
    (file) => file.path === params.path,
  );
  // The workspace already loads and holds the project's PDF, so it needs no second copy.
  const isCompiledPdf = !!file && build?.artifacts?.pdf === file.path;
  const held = isCompiledPdf ? compiledPdf : null;
  const url = file && !isCompiledPdf ? buildFileUrl(projectId, file) : null;
  const [loaded, setLoaded] = useState<{
    url: string;
    blob: Blob;
    text: string | null;
  } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    setError("");
    void (async () => {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok)
          throw new Error(
            "Could not load the build file. Reopen it to try again.",
          );
        const blob = await response.blob();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let text: string | null = null;
        try {
          const decoded = new TextDecoder("utf-8", { fatal: true }).decode(
            bytes,
          );
          if (!decoded.includes("\0")) text = decoded;
        } catch {
          /* Binary files remain available for download. */
        }
        if (!controller.signal.aborted) setLoaded({ url, blob, text });
      } catch (error) {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error
              ? error.message
              : "Could not load the build file.",
          );
      }
    })();
    return () => controller.abort();
  }, [url]);
  const pdf = useMemo(
    () =>
      loaded?.url === url
        ? new File([loaded.blob], params.path, { type: "application/pdf" })
        : null,
    [loaded, params.path, url],
  );
  // The last PDF shows, in its place, until the next version has loaded.
  const output = held ?? pdf;
  const [lastOutput, setLastOutput] = useState(output);
  if (output && output !== lastOutput) setLastOutput(output);
  if (!file)
    return (
      <p role="status" className="p-4 text-sm">
        This file is no longer in the latest build.
      </p>
    );
  const content = loaded?.url === url ? loaded : null;
  if (/\.pdf$/i.test(file.path)) {
    const shown = output ?? lastOutput;
    if (!shown)
      return (
        <p role={error ? "alert" : "status"} className="p-3 text-sm">
          {error || "Loading PDF…"}
        </p>
      );
    const fastPreviewPending =
      isCompiledPdf && (converging || build?.artifacts?.converged === false);
    return (
      <div className="flex h-full min-h-0 flex-col">
        {stale && (
          <p
            role="status"
            className="text-muted-foreground border-b px-2 py-1 text-xs"
          >
            Out of date, recompile
          </p>
        )}
        {!stale && fastPreviewPending && (
          <p
            role="status"
            className="text-muted-foreground flex items-center gap-1.5 border-b px-2 py-1 text-xs"
          >
            {converging && <Spinner className="size-3" aria-hidden="true" />}
            {converging
              ? "Fast preview · updating references…"
              : "Fast preview · references pending full build"}
          </p>
        )}
        {error && !output && (
          <p
            role="alert"
            className="text-destructive border-b px-2 py-1 text-xs"
          >
            {error}
          </p>
        )}
        <div className="min-h-0 flex-1">
          <Suspense
            fallback={<p className="p-3 text-sm">Loading PDF viewer…</p>}
          >
            <PdfViewer
              file={shown}
              filename={file.path}
              onBeforeDownload={isCompiledPdf ? ensureConverged : undefined}
              sync={
                shown === compiledPdf && synctex?.ready
                  ? {
                      index: synctex,
                      reveal,
                      target:
                        pdfJump?.key === synctex.key ? pdfJump.location : null,
                      stale,
                    }
                  : undefined
              }
            />
          </Suspense>
        </div>
      </div>
    );
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2 text-sm">
        <span className="min-w-0 flex-1 truncate">out/{file.path}</span>
        <Button
          size="sm"
          variant="ghost"
          disabled={!content}
          onClick={() =>
            content && downloadFile(content.blob, file.path.split("/").at(-1)!)
          }
        >
          <IconDownload />
          Download
        </Button>
      </div>
      {stale && (
        <p
          role="status"
          className="text-muted-foreground border-b px-3 py-2 text-xs"
        >
          Out of date, recompile
        </p>
      )}
      {error ? (
        <p role="alert" className="text-destructive p-4 text-sm">
          {error}
        </p>
      ) : !content ? (
        <p role="status" className="p-4 text-sm">
          Loading build file…
        </p>
      ) : content.text !== null ? (
        <CodeMirror
          value={content.text}
          readOnly
          editable={false}
          theme={theme}
          height="100%"
          aria-label={`Generated file out/${file.path} (read-only)`}
          className="min-h-0 flex-1 overflow-auto"
        />
      ) : (
        <p className="text-muted-foreground p-4 text-sm">
          Binary file · {file.sizeBytes.toLocaleString()} bytes. Download to
          view.
        </p>
      )}
    </section>
  );
}
