<script lang="ts">
  import { ChevronLeft, ChevronRight, Download } from "@lucide/svelte";
  import { Toolbar, ToolbarButton } from "@ui-sdk/svelte/toolbar";
  import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";

  import DockPanelTools from "#lib/components/ui/dock/dock-panel-tools.svelte";

  import toolbarStyles from "#lib/components/editor/editor-toolbar.module.css";

  let {
    url,
    downloadName = "output.pdf",
    target = null,
    onLocate,
  }: {
    url: string | null;
    downloadName?: string;
    target?: {
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
    } | null;
    onLocate?: (page: number, x: number, y: number) => void;
  } = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  let pageNum = $state(1);
  let pdfDoc = $state.raw<import("pdfjs-dist").PDFDocumentProxy | null>(null);
  const pageCount = $derived(pdfDoc?.numPages ?? 0);
  let error = $state("");
  const viewportScale = 1.25;

  $effect(() => {
    const currentUrl = url;
    pdfDoc = null;
    error = "";
    if (!currentUrl) return;
    let cancelled = false;
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;

    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
        task = pdfjs.getDocument({ url: currentUrl });
        const doc = await task.promise;
        if (cancelled) return;
        pdfDoc = doc;
        pageNum = Math.min(pageNum, doc.numPages) || 1;
      } catch {
        if (!cancelled) error = "Could not load compiled PDF.";
      }
    })();

    return () => {
      cancelled = true;
      void task?.destroy().catch(() => {});
    };
  });

  $effect(() => {
    if (target && target.page >= 1 && target.page <= pageCount) {
      pageNum = target.page;
    }
  });

  $effect(() => {
    const doc = pdfDoc;
    const element = canvas;
    const number = pageNum;
    if (!doc || !element || number < 1 || number > doc.numPages) return;

    let cancelled = false;
    let render: import("pdfjs-dist").RenderTask | undefined;
    void (async () => {
      try {
        const page = await doc.getPage(number);
        if (cancelled) return;
        const viewport = page.getViewport({ scale: viewportScale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        element.width = Math.floor(viewport.width * dpr);
        element.height = Math.floor(viewport.height * dpr);
        element.style.width = `${viewport.width}px`;
        element.style.height = `${viewport.height}px`;
        render = page.render({
          canvas: element,
          viewport,
          transform: [dpr, 0, 0, dpr, 0, 0],
        });
        await render.promise;
      } catch {
        if (!cancelled) error = "Could not render PDF page.";
      }
    })();

    return () => {
      cancelled = true;
      render?.cancel();
    };
  });

  function handleCanvasClick(e: MouseEvent) {
    if ((!e.metaKey && !e.ctrlKey) || !onLocate || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / viewportScale;
    const y = (e.clientY - rect.top) / viewportScale;
    onLocate(pageNum, x, y);
  }
</script>

<DockPanelTools>
  <Toolbar aria-label="PDF tools" class={toolbarStyles.fileTools}>
    <ToolbarButton
      aria-label="Previous page"
      disabled={pageNum <= 1}
      onclick={() => {
        if (pageNum > 1) pageNum -= 1;
      }}
    >
      <ChevronLeft aria-hidden="true" />
    </ToolbarButton>

    <output
      class="text-muted-foreground min-w-14 px-1 text-center text-xs tabular-nums"
    >
      {#if pageCount > 0}
        {pageNum} / {pageCount}
      {:else}
        —
      {/if}
    </output>

    <ToolbarButton
      aria-label="Next page"
      disabled={pageCount === 0 || pageNum >= pageCount}
      onclick={() => {
        if (pageNum < pageCount) pageNum += 1;
      }}
    >
      <ChevronRight aria-hidden="true" />
    </ToolbarButton>

    {#if url}
      <a
        href={url}
        download={downloadName}
        data-slot="toolbar-button"
        aria-label="Download PDF"
      >
        <Download aria-hidden="true" />
        <span>Download PDF</span>
      </a>
    {/if}
  </Toolbar>
</DockPanelTools>

<div
  class="flex h-full min-h-0 flex-1 flex-col items-center overflow-auto bg-(--pdf-surround) p-4"
>
  {#if error}
    <p class="text-destructive py-8 text-xs">{error}</p>
  {:else if !url}
    <p class="text-muted-foreground py-8 text-xs">
      Compile the project to preview its PDF.
    </p>
  {:else}
    <div class="bg-background relative inline-block shadow-md">
      {#if pageCount === 0}
        <div
          class="bg-muted aspect-[612/792] w-[min(765px,85vw)] animate-pulse"
          aria-busy="true"
        ></div>
      {/if}
      <canvas
        bind:this={canvas}
        aria-label="PDF page {pageNum}"
        class="block cursor-crosshair"
        onclick={handleCanvasClick}
      ></canvas>
      {#if target && target.page === pageNum}
        <div
          aria-label="Source location in PDF"
          class="border-highlight bg-highlight/30 pointer-events-none absolute border"
          style="left: {target.x * viewportScale}px; top: {target.y *
            viewportScale}px; width: {Math.max(
            12,
            target.width * viewportScale,
          )}px; height: {Math.max(12, target.height * viewportScale)}px;"
        ></div>
      {/if}
    </div>
  {/if}
</div>
