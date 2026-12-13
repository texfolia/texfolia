import { renderHtml } from "@tanstack/markdown/html";
import { createEffect, createSignal, Show } from "solid-js";

import type { CollaborativeFile } from "#/lib/collaboration/file";
import { imageType } from "#/lib/storage";

export function ArtifactPreview(props: {
  path: string;
  url?: string;
  file?: CollaborativeFile;
}) {
  const [text, setText] = createSignal("");
  const [error, setError] = createSignal("");
  const markdown = () =>
    /\.(?:md|markdown)$/i.test(props.path) || Boolean(props.file);
  const image = () => !props.file && imageType(props.path);
  const canRead = () =>
    markdown() ||
    /\.(?:log|txt|aux|toc|out|bbl|blg|tex|bib)$/i.test(props.path);

  createEffect(
    () => ({ file: props.file, url: props.url, canRead: canRead() }),
    ({ file, url, canRead }) => {
      setError("");
      setText("");
      if (file) {
        const sync = () => setText(file.text.toString());
        file.text.observe(sync);
        sync();
        return () => file.text.unobserve(sync);
      }
      if (!url || !canRead) return;
      const controller = new AbortController();
      void fetch(url, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error("Output is unavailable.");
          return response.text();
        })
        .then((value) => {
          if (!controller.signal.aborted) setText(value);
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setError("Could not open the output.");
        });
      return () => controller.abort();
    },
  );

  return (
    <div class="grid gap-3 p-4">
      <Show when={props.url}>
        {(url) => (
          <a
            class="underline"
            href={url()}
            download={props.path.split("/").at(-1)}
          >
            Download {props.path}
          </a>
        )}
      </Show>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <Show when={image() && props.url}>
        {(url) => <img class="max-w-full" src={url()} alt={props.path} />}
      </Show>
      <Show
        when={canRead()}
        fallback={
          <Show when={!props.url}>
            <p>Compile the project to restore this output.</p>
          </Show>
        }
      >
        <Show
          when={markdown()}
          fallback={<pre class="overflow-auto text-sm">{text()}</pre>}
        >
          <div
            class="assistant-markdown break-words"
            innerHTML={renderHtml(text(), { allowHtml: false })}
          />
        </Show>
      </Show>
    </div>
  );
}
