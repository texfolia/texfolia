let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | undefined;

export function loadPdfJs(): Promise<typeof import("pdfjs-dist")> {
  pdfjsPromise ??= import("pdfjs-dist").then((mod) => {
    if (!mod.GlobalWorkerOptions.workerSrc) {
      mod.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url,
      ).toString();
    }
    return mod;
  });
  return pdfjsPromise;
}
