<script lang="ts">
  import { ChevronLeft, ChevronRight, Download } from "@lucide/svelte";
  import { Toolbar, ToolbarButton } from "@ui-sdk/svelte/toolbar";

  import DockPanelTools from "#lib/components/ui/dock/dock-panel-tools.svelte";

  import toolbarStyles from "#lib/components/editor/editor-toolbar.module.css";

  let {
    url,
    downloadName = "output.pdf",
    target = null as {
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
    } | null,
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
  let pageCount = $state(0);
  let loading = $state(false);
  let error = $state("");
  let viewportScale = $state(1.25);

  let pdfDoc: import("pdfjs-dist").PDFDocumentProxy | null = null;

  async function renderPage(num: number) {
    if (!pdfDoc || !canvas) return;
    try {
      const page = await pdfDoc.getPage(num);
      const viewport = page.getViewport({ scale: viewportScale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    } catch {
      error = "Could not render PDF page.";
    }
  }

  $effect(() => {
    const currentUrl = url;
    if (!currentUrl) {
      pdfDoc = null;
      pageCount = 0;
      return;
    }
    let cancelled = false;
    loading = true;
    error = "";

    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();
        const task = pdfjs.getDocument({ url: currentUrl });
        const doc = await task.promise;
        if (cancelled) {
          void (
            doc as unknown as { destroy?: () => Promise<void> }
          ).destroy?.();
          return;
        }
        pdfDoc = doc;
        pageCount = doc.numPages;
        pageNum = Math.min(pageNum, doc.numPages) || 1;
        await renderPage(pageNum);
      } catch {
        if (!cancelled) error = "Could not load compiled PDF.";
      } finally {
        if (!cancelled) loading = false;
      }
    })();

    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    if (target && target.page >= 1 && target.page <= pageCount) {
      pageNum = target.page;
    }
  });

  $effect(() => {
    const p = pageNum;
    if (pdfDoc && p >= 1 && p <= pageCount) {
      renderPage(p);
    }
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
      {#if loading && pageCount === 0}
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
