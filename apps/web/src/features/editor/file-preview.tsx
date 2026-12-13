import { renderHtml } from "@tanstack/markdown/html";
import { createEffect, createSignal, Show } from "solid-js";

import type { CollaborativeFile } from "#/features/collaboration/file";
import { imageType } from "#/lib/storage";

export function FilePreview(props: {
  path: string;
  url?: string;
  file?: CollaborativeFile;
}) {
  const [text, setText] = createSignal("");
  const [error, setError] = createSignal("");

  const isMarkdown = () =>
    /\.(?:md|markdown)$/i.test(props.path) || Boolean(props.file);
  const isImage = () => !props.file && imageType(props.path);
  const isReadableText = () =>
    isMarkdown() ||
    /\.(?:log|txt|aux|toc|out|bbl|blg|tex|bib)$/i.test(props.path);

  createEffect(
    () => ({
      file: props.file,
      url: props.url,
      readable: isReadableText(),
    }),
    ({ file, url, readable }) => {
      setError("");
      setText("");
      if (file) {
        const sync = () => setText(file.text.toString());
        file.text.observe(sync);
        sync();
        return () => file.text.unobserve(sync);
      }
      if (!url || !readable) return;
      const controller = new AbortController();
      void fetch(url, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error("Preview unavailable.");
          return response.text();
        })
        .then((content) => {
          if (!controller.signal.aborted) setText(content);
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
      class="grid gap-3 overflow-auto p-4"
      aria-label={`Preview ${props.path}`}
    >
      <Show when={props.url}>
        {(url) => (
          <a href={url()} download={props.path.split("/").at(-1)}>
            Download {props.path}
          </a>
        )}
      </Show>
      <Show when={isImage() && props.url}>
        {(url) => <img class="max-w-full" src={url()} alt={props.path} />}
      </Show>
      <Show when={isMarkdown()}>
        {/* renderHtml sanitizes the generated HTML before it reaches the DOM. */}
        <div class="prose max-w-none" innerHTML={renderHtml(text())} />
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
