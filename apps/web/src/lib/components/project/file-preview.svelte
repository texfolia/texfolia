<script lang="ts">
  import { fileProfile } from "#lib/editor/file-profile.ts";

  import PdfViewer from "./pdf-viewer.svelte";

  let {
    path,
    url = null as string | null,
    content = null as string | null,
    target = null as {
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
    } | null,
    onLocate,
  }: {
    path: string;
    url?: string | null;
    content?: string | null;
    target?: {
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
    } | null;
    onLocate?: (page: number, x: number, y: number) => void;
  } = $props();

  const profile = $derived(fileProfile(path));
</script>

{#if profile.preview === "pdf"}
  <PdfViewer
    {url}
    downloadName={path.split("/").pop() || "output.pdf"}
    {target}
    {onLocate}
  />
{:else if profile.preview === "image"}
  <div
    class="bg-chrome-panel flex h-full min-h-0 flex-col items-center justify-center overflow-auto p-4"
  >
    {#if path.endsWith(".svg") && content}
      <img
        src="data:image/svg+xml;charset=utf-8,{encodeURIComponent(content)}"
        alt={path}
        class="max-h-full max-w-full object-contain"
      />
    {:else if url}
      <img src={url} alt={path} class="max-h-full max-w-full object-contain" />
    {/if}
    {#if url}
      <a
        href={url}
        download={path.split("/").pop()}
        class="text-primary mt-3 text-xs underline"
      >
        Download {path}
      </a>
    {/if}
  </div>
{:else if profile.preview === "markdown" && content !== null}
  <div class="bg-background h-full overflow-auto p-6">
    <pre
      class="prose max-w-none font-sans text-sm whitespace-pre-wrap">{content}</pre>
  </div>
{:else if content !== null}
  <div class="bg-background h-full overflow-auto p-4">
    <pre
      class="font-mono text-xs whitespace-pre-wrap select-text">{content}</pre>
  </div>
{:else if url}
  <div
    class="flex h-full flex-col items-center justify-center gap-2 p-6 text-xs"
  >
    <p class="text-muted-foreground">Binary file: {path}</p>
    <a
      href={url}
      download={path.split("/").pop()}
      class="text-primary underline"
    >
      Download {path}
    </a>
  </div>
{:else}
  <div
    class="text-muted-foreground flex h-full items-center justify-center p-6 text-xs"
  >
    Preview unavailable for {path}.
  </div>
{/if}
