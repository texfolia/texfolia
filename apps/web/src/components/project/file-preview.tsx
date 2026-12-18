import { createEffect, createSignal, Show } from "solid-js";

import { PdfSkeleton } from "~/components/ui/skeleton";
import type { CollaborativeFile } from "~/lib/collaboration/file";
import type { FileProfile } from "~/lib/editor/file-profile";
import type { SyncTexBox } from "~/lib/editor/latex/synctex";
import { renderMarkdown } from "~/lib/markdown";

import { PdfViewer } from "./pdf-viewer";

import markdownStyles from "~/components/ui/markdown.module.css";

export function FilePreview(props: {
  path: string;
  profile: FileProfile;
  url?: string;
  pdf?: File | null;
  target?: SyncTexBox;
  onLocate?: (page: number, x: number, y: number) => void;
  file?: CollaborativeFile;
}) {
  const [text, setText] = createSignal("");
  const [downloaded, setDownloaded] = createSignal<File>();
  const [error, setError] = createSignal("");

  const isPdf = () => props.profile.preview === "pdf";
  const isMarkdown = () => props.profile.preview === "markdown";
  const isImage = () => props.profile.preview === "image";
  const isReadableText = () =>
    isMarkdown() ||
    props.profile.preview === "text" ||
    (Boolean(props.file) && !isImage());

  createEffect(
    () => ({
      file: props.file,
      url: props.url,
      readable: isReadableText(),
      pdf: isPdf(),
      path: props.path,
    }),
    ({ file, url, readable, pdf, path }) => {
      setError("");
      setText("");
      setDownloaded(undefined);
      if (file) {
        const sync = () => setText(file.text.toString());
        file.text.observe(sync);
        sync();
        return () => file.text.unobserve(sync);
      }
      if (!url || (!readable && !pdf)) return;
      const controller = new AbortController();
      void fetch(url, { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error("Preview unavailable.");
          if (pdf) {
            const bytes = await response.blob();
            if (!controller.signal.aborted)
              setDownloaded(
                new File([bytes], path.split("/").at(-1)!, {
                  type: "application/pdf",
                }),
              );
          } else {
            const content = await response.text();
            if (!controller.signal.aborted) setText(content);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setError("This file cannot be previewed.");
        });
      return () => controller.abort();
    },
  );

  return (
    <section
      class={[
        "grid min-h-0 min-w-0 content-start gap-3 overflow-auto",
        isPdf() && (props.pdf ?? downloaded() ?? props.url)
          ? "flex-1 bg-(--pdf-surround)"
          : "p-4",
      ]}
      aria-label={`Preview ${props.path}`}
    >
      <Show when={isPdf()}>
        <Show
          when={props.pdf ?? downloaded()}
          fallback={
            <Show when={!error()}>
              <p role="status" class="p-3">
                {props.pdf === undefined && !props.url ? (
                  "PDF unavailable."
                ) : (
                  <PdfSkeleton />
                )}
              </p>
            </Show>
          }
        >
          {(pdf) => (
            <PdfViewer
              pdf={pdf()}
              target={props.target}
              onLocate={props.onLocate}
            />
          )}
        </Show>
      </Show>
      <Show when={(!isPdf() || error()) && props.url}>
        {(url) => (
          <a href={url()} download={props.path.split("/").at(-1)}>
            Download {props.path}
          </a>
        )}
      </Show>
      <Show
        when={
          isImage() &&
          (props.file
            ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text())}`
            : props.url)
        }
      >
        {(url) => <img class="max-w-full" src={url()} alt={props.path} />}
      </Show>
      <Show when={isMarkdown()}>
        {/* renderMarkdown sanitizes the generated HTML before it reaches the DOM. */}
        <div
          class={["prose max-w-none", markdownStyles.markdown]}
          innerHTML={renderMarkdown(text())}
        />
      </Show>
      <Show when={!isMarkdown() && isReadableText()}>
        <pre class="overflow-auto whitespace-pre-wrap">{text()}</pre>
      </Show>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
    </section>
  );
}
