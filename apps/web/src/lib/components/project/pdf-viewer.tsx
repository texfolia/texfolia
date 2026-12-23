import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  RenderTask,
} from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { type MouseEvent, useEffect, useRef, useState } from "react";

import { DockPanelTools } from "#lib/components/ui/dock/dock.tsx";

import toolbarStyles from "#lib/components/editor/editor-toolbar.module.css";

const scale = 1.25;

interface PdfTarget {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function PdfViewer({
  url,
  downloadName,
  target = null,
  onLocate,
}: {
  url: string | null;
  downloadName: string;
  /** A place in the document to show and mark. */
  target?: PdfTarget | null;
  onLocate?: (page: number, x: number, y: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(target?.page ?? 1);
  const [shownTarget, setShownTarget] = useState(target);
  if (target !== shownTarget) {
    setShownTarget(target);
    if (target) setPage(target.page);
  }
  const pageCount = document?.numPages ?? 0;
  const pageNumber = pageCount ? Math.min(page, pageCount) : page;

  // A newer PDF replaces the one that shows only once it has loaded.
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let task: PDFDocumentLoadingTask | undefined;
    void (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
        task = pdfjs.getDocument({ url });
        const loaded = await task.promise;
        if (cancelled) return;
        task = undefined;
        setError("");
        setDocument(loaded);
      } catch {
        if (!cancelled) setError("Could not load compiled PDF.");
      }
    })();
    return () => {
      cancelled = true;
      void task?.destroy().catch(() => {});
    };
  }, [url]);

  useEffect(
    () => () => void document?.loadingTask.destroy().catch(() => {}),
    [document],
  );

  useEffect(() => {
    const element = canvas.current;
    if (!document || !element) return;
    let cancelled = false;
    let rendering: RenderTask | undefined;
    void (async () => {
      try {
        const page = await document.getPage(pageNumber);
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const density = Math.min(window.devicePixelRatio || 1, 2);
        element.width = Math.floor(viewport.width * density);
        element.height = Math.floor(viewport.height * density);
        element.style.width = `${viewport.width}px`;
        element.style.height = `${viewport.height}px`;
        rendering = page.render({
          canvas: element,
          viewport,
          transform: [density, 0, 0, density, 0, 0],
        });
        await rendering.promise;
      } catch {
        if (!cancelled) setError("Could not render PDF page.");
      }
    })();
    return () => {
      cancelled = true;
      rendering?.cancel();
    };
  }, [document, pageNumber]);

  function locate(event: MouseEvent<HTMLCanvasElement>) {
    if (!event.metaKey && !event.ctrlKey) return;
    const { left, top } = event.currentTarget.getBoundingClientRect();
    onLocate?.(
      pageNumber,
      (event.clientX - left) / scale,
      (event.clientY - top) / scale,
    );
  }

  return (
    <>
      <DockPanelTools>
        <Toolbar aria-label="PDF tools" className={toolbarStyles.fileTools}>
          <ToolbarButton
            aria-label="Previous page"
            disabled={pageNumber <= 1}
            onClick={() => setPage(pageNumber - 1)}
          >
            <ChevronLeft aria-hidden="true" />
          </ToolbarButton>
          <output className="text-muted-foreground min-w-14 px-1 text-center text-xs tabular-nums">
            {pageCount ? `${pageNumber} / ${pageCount}` : "—"}
          </output>
          <ToolbarButton
            aria-label="Next page"
            disabled={pageNumber >= pageCount}
            onClick={() => setPage(pageNumber + 1)}
          >
            <ChevronRight aria-hidden="true" />
          </ToolbarButton>
          {url && (
            <a
              href={url}
              download={downloadName}
              data-slot="toolbar-button"
              aria-label="Download PDF"
            >
              <Download aria-hidden="true" />
              <span>Download PDF</span>
            </a>
          )}
        </Toolbar>
      </DockPanelTools>

      <div className="flex h-full min-h-0 flex-1 flex-col items-center overflow-auto bg-(--pdf-surround) p-4">
        {error ? (
          <p className="text-destructive py-8 text-xs">{error}</p>
        ) : !url ? (
          <p className="text-muted-foreground py-8 text-xs">
            Compile the project to preview its PDF.
          </p>
        ) : (
          <div className="bg-background relative inline-block shadow-md">
            {!document && (
              <div
                className="bg-muted aspect-[612/792] w-[min(765px,85vw)] animate-pulse"
                aria-busy="true"
              />
            )}
            <canvas
              ref={canvas}
              aria-label={`PDF page ${pageNumber}`}
              className="block cursor-crosshair"
              onClick={locate}
            />
            {target?.page === pageNumber && (
              <div
                aria-label="Source location in PDF"
                className="border-highlight bg-highlight/30 pointer-events-none absolute border"
                style={{
                  left: target.x * scale,
                  top: target.y * scale,
                  width: Math.max(12, target.width * scale),
                  height: Math.max(12, target.height * scale),
                }}
              />
            )}
          </div>
        )}
      </div>
    </>
  );
}
