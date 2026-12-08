export const pdfWorkerUrl = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

let pdfViewerPromise: Promise<typeof import("./pdf")> | undefined;
let workerPreloaded = false;

/**
 * Starts downloading the lazy PDF viewer chunk and `pdf.worker.min.mjs` in
 * parallel with the PDF binary so first-paint doesn't serialize them.
 */
export function preloadPdfViewer() {
  if (!workerPreloaded && typeof document !== "undefined") {
    workerPreloaded = true;
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.href = pdfWorkerUrl;
    document.head.appendChild(link);
  }
  pdfViewerPromise ??= import("./pdf").catch((error: unknown) => {
    pdfViewerPromise = undefined;
    throw error;
  });
  return pdfViewerPromise;
}
