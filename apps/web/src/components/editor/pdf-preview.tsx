import { Button } from "@ui-sdk/solid/button";
import { createEffect, createMemo, createSignal, Show } from "solid-js";

import { rotatePdfPoint, type SyncTexBox } from "#/lib/editor/latex/synctex";
import { downloadFile } from "#/lib/storage/browser";

export function PdfPreview(props: {
  pdf: File;
  target?: SyncTexBox;
  onLocate?: (page: number, x: number, y: number) => void;
}) {
  const [page, setPage] = createSignal(1);
  const [count, setCount] = createSignal(0);
  const [error, setError] = createSignal("");
  const [geometry, setGeometry] = createSignal<{
    page: number;
    width: number;
    height: number;
    rotation: number;
  }>();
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
      if (target) setPage(target.page);
    },
  );

  createEffect(
    () => ({ pdf: props.pdf, page: page() }),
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
        setCount(document.numPages);
        const pdfPage = await document.getPage(
          Math.min(number, document.numPages),
        );
        if (cancelled) return;
        const viewport = pdfPage.getViewport({ scale: 1.25 });
        const [left = 0, bottom = 0, right = 0, top = 0] = pdfPage.view;
        setGeometry({
          page: pdfPage.pageNumber,
          width: right - left,
          height: top - bottom,
          rotation: pdfPage.rotate,
        });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await pdfPage.render({ canvas, viewport }).promise;
        if (!cancelled) setError("");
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
    <section class="grid justify-items-center gap-3" aria-label="PDF preview">
      <div class="flex items-center gap-3 text-sm">
        <Button
          class="secondary"
          disabled={page() <= 1}
          onClick={() => setPage((value) => value - 1)}
        >
          Previous
        </Button>
        <output>
          {page()} / {count()}
        </output>
        <Button
          class="secondary"
          disabled={page() >= count()}
          onClick={() => setPage((value) => value + 1)}
        >
          Next
        </Button>
        <Button
          class="secondary"
          onClick={() => downloadFile(props.pdf, props.pdf.name)}
        >
          Download PDF
        </Button>
      </div>
      <div class="border-border relative max-w-full overflow-hidden border bg-white">
        <canvas
          class="block max-w-full"
          aria-label={`PDF page ${page()}`}
          ref={(element) => {
            canvas = element;
          }}
          onClick={(event) => {
            const size = geometry();
            if (
              !(event.metaKey || event.ctrlKey) ||
              !size ||
              size.page !== page() ||
              !props.onLocate
            )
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
      <p role="status">{error()}</p>
    </section>
  );
}
