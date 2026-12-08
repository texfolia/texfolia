let pdfViewerPromise: Promise<typeof import("./pdf")> | undefined;
let workerPreloaded = false;

/**
 * Resolves the bundled `pdf.worker.min.mjs` URL lazily so importing this module
 * outside the browser never evaluates `new URL(..., import.meta.url)` at load
 * time (where `import.meta.url` is not a valid base URL in Cloudflare Workers).
 */
export function getPdfWorkerUrl() {
  return new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
}

/**
 * Starts downloading the lazy PDF viewer chunk and `pdf.worker.min.mjs` in
 * parallel with the PDF binary so first-paint doesn't serialize them.
 */
export function preloadPdfViewer() {
  if (!workerPreloaded && typeof document !== "undefined") {
    workerPreloaded = true;
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.href = getPdfWorkerUrl();
    document.head.appendChild(link);
  }
  pdfViewerPromise ??= import("./pdf").catch((error: unknown) => {
    pdfViewerPromise = undefined;
    throw error;
  });
  return pdfViewerPromise;
}
