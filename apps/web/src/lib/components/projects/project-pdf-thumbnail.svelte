<script lang="ts">
  import { loadPdfJs } from "#lib/pdfjs.ts";

  let { url }: { url: string } = $props();
  let canvas: HTMLCanvasElement | undefined = $state();
  let ready = $state(false);

  $effect(() => {
    const source = url;
    const target = canvas;
    if (!target) return;

    ready = false;
    let disposed = false;
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;

    void (async () => {
      try {
        const pdfjs = await loadPdfJs();
        if (disposed) return;
        task = pdfjs.getDocument({ url: source });
        const pdf = await task.promise;
        const page = await pdf.getPage(1);
        if (disposed) return;

        const width = page.getViewport({ scale: 1 }).width;
        const viewport = page.getViewport({ scale: 480 / width });
        target.width = Math.ceil(viewport.width);
        target.height = Math.ceil(viewport.height);
        await page.render({ canvas: target, viewport }).promise;
        if (!disposed) ready = true;
      } catch {
        if (!disposed) ready = false;
      }
    })();

    return () => {
      disposed = true;
      void task?.destroy().catch(() => {});
    };
  });
</script>

<div role="img" aria-label="First PDF page" hidden={!ready} class="size-full">
  <canvas bind:this={canvas} class="h-full w-full object-cover object-top"
  ></canvas>
</div>
