import { FileText } from "@lucide/solid";
import { createSignal, onSettled, Show } from "solid-js";

import { Skeleton } from "~/components/ui/skeleton";
import { ByteBudget } from "~/lib/map-limit";

import styles from "./projects-table.module.css";

const workers = new ByteBudget({ limit: 3, maxBytes: 32 * 1024 * 1024 });

// Keep only the bitmap after rendering. A page of projects can otherwise keep
// dozens of PDF workers, documents and network streams alive at once.
async function renderCover(
  id: string,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
) {
  const response = await fetch(
    `/api/compile/${encodeURIComponent(id)}?cover=1`,
    { signal },
  );
  if (!response.ok) throw new Error("Cover unavailable");
  const cover = await response.json<{
    url: string;
    sizeBytes: number;
  } | null>();
  if (!cover) return false;
  const release = await workers.acquire(cover.sizeBytes);
  try {
    signal.throwIfAborted();
    await drawPage(cover.url, canvas, signal);
    return true;
  } finally {
    release();
  }
}

async function drawPage(
  url: string,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
) {
  const [{ getDocument, GlobalWorkerOptions }, { default: worker }] =
    await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]);
  signal.throwIfAborted();
  GlobalWorkerOptions.workerSrc = worker;
  const loading = getDocument({
    url,
    disableStream: true,
    disableAutoFetch: true,
  });
  const destroy = () => void loading.destroy().catch(() => {});
  signal.addEventListener("abort", destroy, { once: true });
  try {
    const pdf = await loading.promise;
    const page = await pdf.getPage(1);
    signal.throwIfAborted();
    const box = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(512 / box.width, 720 / box.height),
    });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
  } finally {
    signal.removeEventListener("abort", destroy);
    if (!signal.aborted) destroy();
  }
}

export function ProjectCover(props: { id: string }) {
  let canvas!: HTMLCanvasElement;
  const [status, setStatus] = createSignal<
    "loading" | "ready" | "empty" | "error"
  >("loading");
  onSettled(() => {
    const controller = new AbortController();
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void renderCover(props.id, canvas, controller.signal).then(
          (ready) => {
            if (!controller.signal.aborted)
              setStatus(ready ? "ready" : "empty");
          },
          () => {
            if (!controller.signal.aborted) setStatus("error");
          },
        );
      },
      { rootMargin: "120px" },
    );
    observer.observe(canvas.parentElement!);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  });
  return (
    <div class={styles.cover}>
      <canvas
        ref={(element) => {
          canvas = element;
        }}
        role="img"
        aria-label="First PDF page"
        hidden={status() !== "ready"}
      />
      <Show when={status() !== "ready"}>
        <span class="text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-3 text-center text-xs">
          <Show when={status() !== "loading"}>
            <FileText class="size-8" strokeWidth={1.25} aria-hidden="true" />
          </Show>
          {status() === "loading" ? (
            <span class="absolute inset-3 flex justify-center sm:inset-6">
              <Skeleton class="aspect-[1/1.414] w-full max-w-[19rem] self-start rounded-t-[2px]" />
            </span>
          ) : status() === "empty" ? (
            "No PDF yet"
          ) : (
            "Preview unavailable"
          )}
        </span>
      </Show>
    </div>
  );
}
