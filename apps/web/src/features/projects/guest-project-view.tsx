import { createMemo, createSignal, For, onSettled, Show } from "solid-js";

import { Button } from "#/components/ui/button";
import { usePageTheme } from "#/features/editor/themes/use-page-theme";
import type { GuestProject } from "#/features/projects/load";

export function GuestProjectView(props: { project: GuestProject }) {
  usePageTheme(() => undefined);
  const project = props.project;
  const [file, setFile] = createSignal<GuestProject["documents"][number]>();
  const [text, setText] = createSignal("");
  const [error, setError] = createSignal("");
  let pending: AbortController | undefined;
  const source = createMemo(() => {
    const id = file()?.id;
    return id ? `/api/sources/${project.id}/${id}` : "";
  });

  async function select(document: GuestProject["documents"][number]) {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    setFile(document);
    setText("");
    setError("");
    if (document.kind !== "text") return;
    try {
      const response = await fetch(
        `/api/sources/${project.id}/${document.id}`,
        {
          signal: controller.signal,
        },
      );
      if (!response.ok) throw new Error("File unavailable");
      const content = await response.text();
      if (!controller.signal.aborted) setText(content);
    } catch {
      if (!controller.signal.aborted) setError("This file is unavailable.");
    }
  }

  onSettled(() => {
    const first =
      project.documents.find(
        (document) => document.id === project.mainFile?.id,
      ) ?? project.documents[0];
    if (first) void select(first);
    return () => pending?.abort();
  });

  return (
    <main class="mx-auto max-w-5xl px-6 py-12">
      <h1 class="text-3xl font-semibold">{project.name}</h1>
      <p class="text-muted-foreground mt-2 text-sm">View-only access</p>
      <div class="mt-5 grid gap-4 md:grid-cols-[12rem_1fr]">
        <nav class="grid content-start gap-2" aria-label="Project files">
          <For each={project.documents}>
            {(document) => (
              <Button
                variant="outline"
                class="secondary"
                onClick={() => select(document)}
              >
                {document.path}
              </Button>
            )}
          </For>
        </nav>
        <section
          class="border-border bg-background text-foreground min-w-0 rounded-lg border p-4"
          aria-label="File preview"
        >
          <Show when={error()}>
            {(message) => <p role="alert">{message()}</p>}
          </Show>
          <Show
            when={file()?.kind === "text"}
            fallback={
              <Show when={source()}>
                {(url) => (
                  <a class="underline" href={url()} download>
                    Download file
                  </a>
                )}
              </Show>
            }
          >
            <pre class="overflow-auto text-sm">{text()}</pre>
          </Show>
        </section>
      </div>
    </main>
  );
}
