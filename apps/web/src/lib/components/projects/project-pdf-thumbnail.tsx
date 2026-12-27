import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useEffect, useRef, useState } from "react";

import { cn } from "#lib/components/ui/cn.ts";

const WIDTH = 480;
const MAX_DRAWING = 2;

const drawing = new Set<Promise<void>>();

async function drawFirstPage(
  canvas: HTMLCanvasElement,
  url: string,
  signal: AbortSignal,
) {
  const pdfjs = await import("pdfjs-dist");
  signal.throwIfAborted();
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  // One page needs a small part of the file.
  const task = pdfjs.getDocument({
    url,
    disableAutoFetch: true,
    disableStream: true,
  });
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
  });
  const draw = async () => {
    const page = await (await task.promise).getPage(1);
    const { width } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: WIDTH / width });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
  };
  try {
    // pdf.js may never answer once its task is destroyed.
    await Promise.race([draw(), aborted]);
  } finally {
    void task.destroy().catch(() => {});
  }
}

/** Draws the first page of a PDF once it is near the viewport, and nothing until then. */
export function ProjectPdfThumbnail({ url }: { url: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drawnUrl, setDrawnUrl] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const unmounted = new AbortController();
    const { signal } = unmounted;
    let near = false;
    let waiting = false;

    async function drawInTurn() {
      waiting = true;
      while (drawing.size >= MAX_DRAWING) await Promise.race(drawing);
      waiting = false;
      if (!near || signal.aborted) return;
      observer.disconnect();
      const drawn = drawFirstPage(canvas, url, signal)
        .then(() => setDrawnUrl(url))
        // A preview that cannot be drawn stays empty.
        .catch(() => {})
        .finally(() => drawing.delete(drawn));
      drawing.add(drawn);
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        near = entry!.isIntersecting;
        if (near && !waiting) void drawInTurn();
      },
      // The list scrolls in a container of its own.
      { rootMargin: "200px", scrollMargin: "200px" },
    );
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      unmounted.abort();
    };
  }, [url]);

  return (
    <div
      role="img"
      aria-label="First PDF page"
      className={cn("size-full", drawnUrl !== url && "invisible")}
    >
      <canvas
        ref={canvasRef}
        className="h-full w-full object-cover object-top"
      />
    </div>
  );
}
