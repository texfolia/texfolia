import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useEffect, useRef, useState } from "react";

const WIDTH = 480;

/** Draws the first page of a PDF, and nothing until it has. */
export function ProjectPdfThumbnail({ url }: { url: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drawnUrl, setDrawnUrl] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;

    async function draw(canvas: HTMLCanvasElement) {
      const pdfjs = await import("pdfjs-dist");
      if (disposed) return;
      pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
      task = pdfjs.getDocument({ url });
      const page = await (await task.promise).getPage(1);
      if (disposed) return;
      const { width } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: WIDTH / width });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      if (!disposed) setDrawnUrl(url);
    }
    // A preview that cannot be drawn stays empty.
    draw(canvas).catch(() => {});

    return () => {
      disposed = true;
      void task?.destroy().catch(() => {});
    };
  }, [url]);

  return (
    <div
      role="img"
      aria-label="First PDF page"
      hidden={drawnUrl !== url}
      className="size-full"
    >
      <canvas
        ref={canvasRef}
        className="h-full w-full object-cover object-top"
      />
    </div>
  );
}
