import { ChevronLeft, ChevronRight, Download } from "@lucide/solid";
import { Toolbar, ToolbarButton } from "@ui-sdk/solid/toolbar";
import { createEffect, createMemo, createSignal, Show } from "solid-js";

import { DockPanelTools } from "~/components/ui/dock";
import { Skeleton } from "~/components/ui/skeleton";
import { rotatePdfPoint, type SyncTexBox } from "~/lib/editor/latex/synctex";
import { downloadFile } from "~/lib/source-browser";

import { PdfSkeleton } from "./pdf-skeleton";

import toolbar from "../editor/editor-toolbar.module.css";

export function PdfViewer(props: {
  pdf: File;
  target?: SyncTexBox;
  onLocate?: (page: number, x: number, y: number) => void;
}) {
  const [requestedPage, setRequestedPage] = createSignal(1);
  const [error, setError] = createSignal("");
  const [pageSize, setPageSize] = createSignal<{
    width: number;
    height: number;
  }>();
  const [geometry, setGeometry] = createSignal<{
    page: number;
    count: number;
    width: number;
    height: number;
    rotation: number;
  }>();
  const page = () => geometry()?.page ?? 1;
  const count = () => geometry()?.count ?? 0;
  let canvas: HTMLCanvasElement | undefined;

  const highlight = createMemo(() => {
    const target = props.target;
    const size = geometry();
    if (!target || !size || size.page !== target.page) return;
    const start = rotatePdfPoint(
      target.x / size.width,
      target.y / size.height,
      size.rotation,
    );
    const end = rotatePdfPoint(
      (target.x + target.width) / size.width,
      (target.y + target.height) / size.height,
      size.rotation,
    );
    return {
      left: `${Math.min(start.x, end.x) * 100}%`,
      top: `${Math.min(start.y, end.y) * 100}%`,
      width: `${Math.abs(end.x - start.x) * 100}%`,
      height: `${Math.abs(end.y - start.y) * 100}%`,
    };
  });

  createEffect(
    () => props.target,
    (target) => {
      if (target) setRequestedPage(target.page);
    },
  );

  createEffect(
    () => ({ pdf: props.pdf, page: requestedPage() }),
    ({ pdf, page: number }) => {
      let cancelled = false;
      let close: (() => void) | undefined;
      void (async () => {
        const [
          { getDocument, GlobalWorkerOptions },
          { default: worker },
          data,
        ] = await Promise.all([
          import("pdfjs-dist"),
          import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
          pdf.arrayBuffer(),
        ]);
        if (cancelled || !canvas) return;
        GlobalWorkerOptions.workerSrc = worker;
        const loading = getDocument({ data });
        close = () => void loading.destroy().catch(() => {});
        const document = await loading.promise;
        if (cancelled) return;
        const pdfPage = await document.getPage(
          Math.min(number, document.numPages),
        );
        if (cancelled) return;
        const viewport = pdfPage.getViewport({ scale: 1.25 });
        const density = Math.min(window.devicePixelRatio || 1, 2);
        const [left = 0, bottom = 0, right = 0, top = 0] = pdfPage.view;
        setPageSize({ width: viewport.width, height: viewport.height });
        canvas.width = Math.floor(viewport.width * density);
        canvas.height = Math.floor(viewport.height * density);
        canvas.style.width = `${viewport.width}px`;
        await pdfPage.render({
          canvas,
          viewport,
          transform: [density, 0, 0, density, 0, 0],
        }).promise;
        if (cancelled) return;
        setGeometry({
          page: pdfPage.pageNumber,
          count: document.numPages,
          width: right - left,
          height: top - bottom,
          rotation: pdfPage.rotate,
        });
        setError("");
      })().catch(() => {
        if (!cancelled) setError("Could not render the PDF.");
      });
      return () => {
        cancelled = true;
        close?.();
      };
    },
  );

  return (
    <section
      class="grid min-w-0 justify-items-center p-3"
      aria-label="PDF preview"
    >
      <DockPanelTools>
        <Toolbar class={toolbar.fileTools} aria-label="PDF tools">
          <ToolbarButton
            aria-label="Previous"
            title="Previous page"
            disabled={page() <= 1}
            onClick={() => setRequestedPage(page() - 1)}
          >
            <ChevronLeft aria-hidden="true" />
          </ToolbarButton>
          <output class="min-w-[3.5rem] px-1 text-center text-xs tabular-nums">
            {count() ? (
              `${page()} / ${count()}`
            ) : (
              <Skeleton class="mx-auto h-3 w-10" />
            )}
          </output>
          <ToolbarButton
            aria-label="Next"
            title="Next page"
            disabled={page() >= count()}
            onClick={() => setRequestedPage(page() + 1)}
          >
            <ChevronRight aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            title="Download PDF"
            aria-label="Download PDF"
            onClick={() => downloadFile(props.pdf, props.pdf.name)}
          >
            <Download aria-hidden="true" />
            <span>Download PDF</span>
          </ToolbarButton>
        </Toolbar>
      </DockPanelTools>
      <div
        hidden={!geometry() || !!error()}
        class="relative max-w-full overflow-hidden bg-white shadow-sm"
      >
        <canvas
          class="block max-w-full"
          aria-label={`PDF page ${page()}`}
          ref={(element) => {
            canvas = element;
          }}
          onClick={(event) => {
            const size = geometry();
            if (!(event.metaKey || event.ctrlKey) || !size || !props.onLocate)
              return;
            const bounds = event.currentTarget.getBoundingClientRect();
            if (!bounds.width || !bounds.height) return;
            const point = rotatePdfPoint(
              (event.clientX - bounds.left) / bounds.width,
              (event.clientY - bounds.top) / bounds.height,
              -size.rotation,
            );
            props.onLocate(
              size.page,
              point.x * size.width,
              point.y * size.height,
            );
          }}
        />
        <Show when={highlight()}>
          {(style) => (
            <span
              aria-label="Source location in PDF"
              class="border-highlight bg-highlight/30 pointer-events-none absolute border"
              style={style()}
            />
          )}
        </Show>
      </div>
      <p class="text-muted-foreground w-full text-center text-sm" role="status">
        {error() || (!geometry() && <PdfSkeleton size={pageSize()} />)}
      </p>
    </section>
  );
}
